import { listStudyAttempts } from '../lib/attempts';
import { listExamAttempts } from '../lib/examAttempts';
import { isGuestUserId } from '../lib/localStore';
import { supabase } from '../lib/supabase';
import type { StudyAttempt, ExamAttempt } from '../types';

type Fields = 'id' | 'created_at' | 'result_status' | 'score' | 'grading_method' | 'user_answer';
type Study = Pick<StudyAttempt, Fields | 'standard_id' | 'ai_reason'>;
type Exam = Pick<ExamAttempt, Fields | 'question_id' | 'ai_summary'> & { paper_year?: unknown };

// A capped first page would hide old study days and inflate apparent recoveries.
export async function readPages<T>(read: (start:number,end:number) => Promise<T[]>) {
  const rows: T[] = [];
  const size = 500;
  for (;;) {
    const page = await read(rows.length, rows.length+size-1);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

export async function recordAttempts(userId: string, signal: AbortSignal): Promise<(Study|Exam)[]> {
  const db = supabase;
  if (!db || isGuestUserId(userId)) {
    const [study,exam] = await Promise.all([listStudyAttempts(userId),listExamAttempts(userId)]);
    return [...study,...exam.map(a => ({ ...a, paper_year:a.raw_grading_result?.paperYear }))];
  }

  async function page<T>(table: 'study_attempts'|'exam_attempts', fields:string, start:number, end:number) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    if (signal.aborted) stop();
    signal.addEventListener('abort',stop);
    const timer = setTimeout(stop,15000);
    try {
      const {data,error} = await db!.from(table).select('id,created_at,result_status,score,grading_method,user_answer,'+fields)
        .eq('user_id',userId).neq('result_status','SKIPPED')
        .order('created_at',{ascending:false}).order('id',{ascending:false}).range(start,end).abortSignal(controller.signal);
      if (error) throw error;
      return (data ?? []) as unknown as T[];
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort',stop);
    }
  }
  const [study,exam] = await Promise.all([
    readPages((start,end) => page<Study>('study_attempts','standard_id,ai_reason',start,end)),
    readPages((start,end) => page<Exam>('exam_attempts','question_id,ai_summary,paper_year:raw_grading_result->>paperYear',start,end))
  ]);
  return [...study,...exam];
}
