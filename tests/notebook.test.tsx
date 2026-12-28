import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildProgressItems } from '../src/pages/HomePage';
import { ResultPanel } from '../src/components/ResultPanel';
import { sampleStandards } from '../src/data/sampleStandards';
import type { UserStandardStats } from '../src/types';

describe('학습노트', () => {
  it('활성 문항과 최근 풀이로만 각 편의 진도와 정답 수를 집계한다', () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map(id => ({
      ...sampleStandards[0], id, part_no: 1, is_active: id !== 'd',
    }));
    const stats = ['a', 'b', 'c', 'd'].map((id, index) => ({
      standard_id: id, attempt_count: id === 'c' ? 0 : 3,
      last_result_status: index === 1 ? 'REVIEW' : 'EXCELLENT',
    })) as UserStandardStats[];
    const parts = buildProgressItems(rows, stats);
    expect(parts[0]).toMatchObject({ part: 1, done: 2, correct: 1, total: 4 });
    expect(parts[1]).toMatchObject({ part: 2, done: 0, correct: 0, total: 0 });
  });

  it.each(['ai', 'rule-fallback'] as const)('결과의 실제 채점 방식과 근거 연도를 읽는다 (%s)', method => {
    const html = renderToStaticMarkup(<ResultPanel
      standard={{ ...sampleStandards[0], exam_years: ['2020', '2026'] }}
      userAnswer="직접 작성한 예시"
      result={{ score: 80, resultStatus: 'CORRECT', reason: '요건을 확인했습니다.', shouldAddWrongNote: false }}
      metadata={{ gradingMethod: method, gradingModel: null, rawGradingResult: null }}
      onAddWrongNote={vi.fn()} onReportIssue={vi.fn()} onNext={vi.fn()} />);
    expect(html).toContain('80점 · 정답');
    expect(html).toContain(method === 'ai' ? 'AI 채점' : '규칙 채점');
    expect(html).toContain('2020, 2026');
    expect(html.indexOf('내 답안')).toBeLessThan(html.indexOf('모범답안'));
    expect(html).toContain('다음 문제');
  });
});
