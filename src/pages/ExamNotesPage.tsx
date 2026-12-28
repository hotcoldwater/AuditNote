import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { NotebookIndex } from '../components/Notebook';
import { PracticeSetup } from '../components/PracticeSetup';
import { loadLatestExamAttemptMap } from '../lib/examAttempts';
import { useAuth } from '../lib/auth';
import { fetchExamQuestions, getAvailableExamParts, getAvailableExamYears } from '../lib/examQuestions';
import { getStudyPartTitle } from '../lib/partMeta';
import type { ExamAttempt, ExamQuestion } from '../types';

export function buildExamProgressItems(questions: ExamQuestion[], latest: Map<string, ExamAttempt>) {
  return getAvailableExamParts(questions).map(part => {
    const rows = questions.filter(q => q.part_no === part);
    const results = rows.map(q => latest.get(q.id)?.result_status).filter(s => s && s !== 'SKIPPED');
    return { part, title: getStudyPartTitle(part) || rows[0].part_title, total: rows.length, done: results.length,
      correct: results.filter(s => s === 'EXCELLENT' || s === 'CORRECT').length };
  });
}

export function ExamNotesPage() {
  const { user } = useAuth();
  const [query, setQuery] = useSearchParams();
  const [questions, setQuestions] = useState<ExamQuestion[] | null>(null);
  const [latest, setLatest] = useState(new Map<string, ExamAttempt>());
  const [notice, setNotice] = useState<string>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!user) return;
    let active = true;
    setQuestions(null);
    setNotice(undefined);
    Promise.all([fetchExamQuestions(), loadLatestExamAttemptMap(user.id)]).then(([payload, attempts]) => {
      if (!active) return;
      setNotice(payload.notice);
      setQuestions(payload.questions);
      setLatest(attempts);
    }).catch(() => {
      if (!active) return;
      setNotice('기출문제를 불러올 수 없습니다.');
      setQuestions([]);
    });
    return () => { active = false; };
  }, [user?.id, retry]);
  const onRetry = () => setRetry(n => n+1);
  if (query.get('setup')) return <PracticeSetup notice={notice} onRetry={onRetry}
    years={getAvailableExamYears(questions ?? [])} items={questions?.map(q => ({
      id: q.id, part: q.part_no, partTitle: getStudyPartTitle(q.part_no) || q.part_title,
      chapter: q.chapter_no, chapterTitle: q.chapter_title, years: q.exam_years,
      title: [q.section_title || q.chapter_title, q.problem_no && '문제 '+q.problem_no].filter(Boolean).join(' · '),
      status: latest.get(q.id)?.result_status
    })) ?? null}/>;
  return <NotebookIndex exam items={questions && buildExamProgressItems(questions, latest)} notice={notice}
    onRetry={onRetry} onStart={() => setQuery({ setup: '1' })}/>;
}
