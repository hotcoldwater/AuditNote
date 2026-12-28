import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const supabaseMock = vi.hoisted(() => ({
  isSupabaseConfigured: false,
  supabase: null as null,
  getAccessToken: vi.fn(async () => null as string | null),
}));

vi.mock('../src/lib/supabase', () => supabaseMock);

import { gradeAnswer } from '../src/lib/aiGrading';

const baseInput = {
  title: '감사인의 독립성',
  correctAnswer: '감사인은 독립성과 객관성을 유지해야 한다.',
  userAnswer: '감사인은 독립성과 객관성을 유지해야 한다.',
  requiredKeywords: ['독립성', '객관성'],
  optionalKeywords: ['신뢰성'],
};

describe('gradeAnswer fallback (AI 호출 실패 시 규칙 기반 채점)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    supabaseMock.isSupabaseConfigured = false;
    supabaseMock.getAccessToken.mockResolvedValue('fixture-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('/api/grade 호출이 네트워크 오류로 실패하면 규칙 기반 채점으로 대체한다', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Failed to fetch'));

    const { result, metadata } = await gradeAnswer(baseInput);

    expect(metadata.gradingMethod).toBe('rule-fallback');
    expect(metadata.fallbackNotice).toContain('규칙 기반 채점');
    expect(result.score).toBeGreaterThan(0);
  });

  it('/api/grade가 에러 응답을 반환하면 규칙 기반 채점으로 대체한다', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'OpenAI API 호출에 실패했습니다.' }),
    });

    const { metadata } = await gradeAnswer(baseInput);

    expect(metadata.gradingMethod).toBe('rule-fallback');
  });

  it('AI 응답 payload가 잘못된 형태이면(score 누락) 규칙 기반 채점으로 대체한다', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ result: { resultStatus: 'CORRECT', reason: '이유' } }),
    });

    const { metadata } = await gradeAnswer(baseInput);

    expect(metadata.gradingMethod).toBe('rule-fallback');
    expect(metadata.rawGradingResult).toMatchObject({ fallbackReason: 'invalid_ai_payload' });
  });

  it('AI 응답이 정상이면 규칙 기반 fallback을 타지 않고 AI 결과를 사용한다', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        result: { score: 88, resultStatus: 'CORRECT', reason: '정확한 답안입니다.' },
        metadata: { gradingMethod: 'ai', gradingModel: 'gpt-test' },
      }),
    });

    const { metadata } = await gradeAnswer(baseInput);

    expect(metadata.gradingMethod).toBe('ai');
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('게스트가 제출한 짧은 0점 답안은 건너뛴 문항과 구분한다', async () => {
    supabaseMock.getAccessToken.mockResolvedValue(null);
    const { result } = await gradeAnswer({
      ...baseInput,
      userAnswer: '별개의 사례입니다.',
      requiredKeywords: [],
      optionalKeywords: [],
    });
    expect(result.score).toBe(0);
    expect(result.resultStatus).toBe('WRONG');
    expect(result.shouldAddWrongNote).toBe(true);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('규칙 채점에서 충분히 일치한 답안은 근거 없는 감점 안내를 표시하지 않는다', async () => {
    supabaseMock.getAccessToken.mockResolvedValue(null);
    const { result } = await gradeAnswer(baseInput);
    expect(result.resultStatus).toBe('EXCELLENT');
    expect(result.reason).not.toContain('보완할 부분');
    expect(result.reason).toContain('독립성');
  });

  it('미응답 답안은 AI 호출 없이 바로 SKIPPED 처리한다', async () => {
    const { result, metadata } = await gradeAnswer({ ...baseInput, userAnswer: '모르겠어요' });

    expect(result.resultStatus).toBe('SKIPPED');
    expect(metadata.gradingMethod).toBe('rule');
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

describe('gradeAnswer 접근 제어 (게스트 · 한도)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    supabaseMock.isSupabaseConfigured = true;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    supabaseMock.isSupabaseConfigured = false;
    supabaseMock.getAccessToken.mockResolvedValue(null);
  });

  it('게스트(세션 없음)는 AI를 호출하지 않고 규칙 기반 채점과 회원가입 안내를 받는다', async () => {
    supabaseMock.getAccessToken.mockResolvedValue(null);

    const { result, metadata } = await gradeAnswer(baseInput);

    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(metadata.gradingMethod).toBe('rule-fallback');
    expect(metadata.fallbackNotice).toContain('회원가입');
    expect(metadata.rawGradingResult).toMatchObject({ fallbackReason: 'guest_mode' });
    expect(result.score).toBeGreaterThan(0);
  });

  it('로그인 사용자는 Authorization 헤더를 붙여 호출하고, 한도 초과(429)면 서버 안내문으로 대체한다', async () => {
    supabaseMock.getAccessToken.mockResolvedValue('jwt-token');
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: '오늘의 AI 채점 한도(50회)를 모두 사용했습니다.', code: 'QUOTA_EXCEEDED' }),
    });

    const { metadata } = await gradeAnswer(baseInput);

    const [, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt-token');
    expect(metadata.gradingMethod).toBe('rule-fallback');
    expect(metadata.fallbackNotice).toContain('한도');
    expect(metadata.rawGradingResult).toMatchObject({ fallbackReason: 'quota_exceeded' });
  });
});
