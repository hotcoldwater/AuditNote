import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchingItems, type PracticeItem } from '../src/components/PracticeSetup';
import { recentCount } from '../src/components/HistoryNotebook';
import { buildExamProgressItems } from '../src/pages/ExamNotesPage';
import { gradeExamAnswer } from '../src/lib/examGrading';
import { buildExamPaperOverview, loadExamPaperDrafts, saveExamPaperDraft } from '../src/lib/examPapers';
import type { ExamAttempt, ExamPaperQuestionResult, ExamQuestion } from '../src/types';

vi.mock('../src/lib/supabase', () => ({ supabase:null, isSupabaseConfigured:false, getAccessToken:async () => null }));

const questions = ['a','b','c'].map(id => ({
  id, part_no:1, question_text:'감사 증거', answer_text:'충분하고 적합한 증거를 입수한다.'
})) as ExamQuestion[];
const input = { questionText:questions[0].question_text, correctAnswer:questions[0].answer_text };

afterEach(() => vi.unstubAllGlobals());

describe('학습 범위와 기록', () => {
  it('기출 및 맞춘 항목 제외 조건을 함께 반영한다', () => {
    const items = [null,'CORRECT','REVIEW','EXCELLENT','WRONG'].map((status,i) =>
      ({ status, id:String(i), years:i === 4 ? [] : ['2025'] })) as PracticeItem[];
    expect(matchingItems(items,true,true).map(r => r.id)).toEqual(['0','2']);
    expect(matchingItems(items,false,true).map(r => r.id)).toEqual(['0','2','4']);
    expect(matchingItems(items,false,false)).toHaveLength(5);
  });

  it('단원 진도는 건너뛴 문제를 제외한다', () => {
    const latest = new Map([['a',{result_status:'EXCELLENT'}],['b',{result_status:'WRONG'}],
      ['c',{result_status:'SKIPPED'}]] as [string,ExamAttempt][]);
    expect(buildExamProgressItems(questions,latest)[0]).toMatchObject({total:3,done:2,correct:1});
  });

  it('한국 자정 기준 오늘 포함 7일만 집계한다', () => {
    const dates = ['2026-12-21T14:59:59Z','2026-12-21T15:00:00Z','2026-12-27T15:00:00Z','2026-12-28T15:00:00Z'];
    expect(recentCount(dates,new Date('2026-12-28T03:00:00Z'))).toBe(2);
  });
});

describe('기출 답안과 시험', () => {
  it('직접 작성한 0점과 건너뛴 문항을 구분한다', async () => {
    const wrong = await gradeExamAnswer({...input,userAnswer:'xyz'});
    const empty = await gradeExamAnswer({...input,userAnswer:''});
    expect(wrong.result).toMatchObject({score:0,resultStatus:'WRONG',shouldAddWrongNote:true});
    expect(empty.result.resultStatus).toBe('SKIPPED');
  });

  it('미작성 문항은 총 문항에 포함하되 제출 수에서는 제외한다', async () => {
    const skipped = await gradeExamAnswer({...input,userAnswer:''});
    const answered = await gradeExamAnswer({...input,userAnswer:input.correctAnswer});
    const results: ExamPaperQuestionResult[] = questions.map((q,i) => {
      const attempt = i ? skipped : answered;
      return {questionId:q.id,index:i+1,userAnswer:i ? '' : input.correctAnswer,answerImages:[],
        scoring:attempt.result,details:attempt.details,metadata:attempt.metadata};
    });
    expect(buildExamPaperOverview('2025',questions,results)).toMatchObject({
      score:Math.round(answered.result.score/3),submittedCount:1,totalCount:3
    });
  });

  it('문항 이동 시 응시 연도와 계정별로 답안을 유지한다', () => {
    const data = new Map<string,string>();
    vi.stubGlobal('window',{localStorage:{ getItem:(k:string)=>data.get(k), setItem:(k:string,v:string)=>data.set(k,v) }});
    const draft = {questionId:'a', userAnswer:'작성한 답안', answerImages:[]};
    expect(saveExamPaperDraft('one','2025',draft)).toBe(true);
    saveExamPaperDraft('one','2025',{...draft,questionId:'b'});
    expect(loadExamPaperDrafts('one','2025').a).toEqual(draft);
    expect(loadExamPaperDrafts('one','2024')).toEqual({});
    expect(loadExamPaperDrafts('two','2025')).toEqual({});
  });

  it('임시저장 실패를 UI에 전달한다', () => {
    vi.stubGlobal('window',{localStorage:{getItem:()=>null,setItem:()=>{ throw new Error('storage full'); }}});
    expect(saveExamPaperDraft('one','2025',{questionId:'a',userAnswer:'작성',answerImages:[]})).toBe(false);
  });
});
