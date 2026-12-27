import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const edge = vi.hoisted(() => vi.fn());
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  getAccessToken: async () => 'test-token',
  supabase: { functions: { invoke: edge } },
}));

import { gradeAnswer } from '../src/lib/aiGrading';
import { gradeExamAnswer } from '../src/lib/examGrading';
import { summarizeExamPaperWithAi } from '../src/lib/examPapers';

const pages = vi.fn();
const text = {
  title: '감사', questionText: '감사증거 요건',
  correctAnswer: '충분하고 적합한 감사증거', userAnswer: '충분하고 적합한 감사증거',
};
const image = { ...text, userAnswer: '', answerImages: [{ id: 'sample-image', mimeType: 'image/jpeg', name: 'answer.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' }] };
const summary = { year: '2026', score: 80, questionResults: [] };
const reply = { summary: '총평', advice: '복습' };
const failure = (status: number, code: string) => ({
  error: new Error('Request failed'),
  response: Response.json({ code, error: '한도 초과' }, { status }),
});

describe('채점 서버 전환', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', pages);
    edge.mockReset();
    pages.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([[404, 'NOT_FOUND'], [503, 'SERVER_MISCONFIGURED']] as const)(
    '사용량을 차감하지 않은 오류 %i 에서만 총평을 재요청한다', async (status, code) => {
      edge.mockResolvedValueOnce(failure(status, code));
      pages.mockResolvedValueOnce(Response.json(reply));
      expect(await summarizeExamPaperWithAi(summary)).toEqual(reply);
      expect(pages).toHaveBeenCalledTimes(1);
      expect(pages).toHaveBeenCalledWith('/api/grade-exam-summary', expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      }));
    },
  );

  it.each([[401,'AUTH_INVALID'], [403,'FORBIDDEN'], [429,'QUOTA_EXCEEDED'], [503,'QUOTA_UNAVAILABLE'], [502,'IMAGE_GRADING_FAILED']] as const)(
    '오류 %i 발생 시 한도나 인증을 다시 요청하지 않는다', async (status, code) => {
      edge.mockImplementation(() => failure(status, code));
      expect((await gradeAnswer(text)).metadata.gradingMethod).toBe('rule-fallback');
      expect((await gradeExamAnswer(text)).metadata.gradingMethod).toBe('rule-fallback');
      expect(await summarizeExamPaperWithAi(summary)).toBeNull();
      expect(pages).not.toHaveBeenCalled();
    },
  );

  it('응답이 유실되면 사진을 0점으로 처리하지 않고 재시도도 하지 않는다', async () => {
    edge.mockResolvedValue({ error: new Error('timeout') });
    await expect(gradeAnswer(image)).rejects.toThrow('사진');
    await expect(gradeExamAnswer(image)).rejects.toThrow('사진');
    expect(pages).not.toHaveBeenCalled();
  });

  it('사진만 첨부해도 서버의 AI 점수를 유지한다', async () => {
    const data = {
      result: { resultStatus: 'EXCELLENT', score: 95 },
      details: { score: 95 }, metadata: { gradingMethod: 'ai' },
    };
    edge.mockResolvedValue({ data, error: null });
    expect((await gradeAnswer(image)).result.score).toBe(95);
    expect((await gradeExamAnswer(image)).result.score).toBe(95);
    expect(pages).not.toHaveBeenCalled();
  });
});
