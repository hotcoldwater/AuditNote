import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { gradeExamAnswer } from '../lib/examGrading';
import { recordExamAttempt } from '../lib/examAttempts';
import { fetchExamQuestions, formatExamText, getExamQuestionsByYear } from '../lib/examQuestions';
import {
  buildExamPaperOverview,
  clearExamPaperDrafts,
  loadExamPaperDrafts,
  saveExamPaperDraft,
  summarizeDraftAnswer,
  summarizeExamPaperWithAi,
} from '../lib/examPapers';
import { useAuth } from '../lib/auth';
import type { AnswerImage, ExamPaperAnswerDraft, ExamPaperQuestionResult, ExamQuestion } from '../types';
import { AnswerComposer } from './AnswerComposer';
import { ExamReviewStatusBadge, ExamReviewTools } from './ExamReviewTools';
import { RichTextContent } from './RichTextContent';
import { NotebookIcon } from './NotebookIcon';
import { ExamResultPanel } from './ExamResultPanel';
import { Status } from './Notebook';

export function ExamPaperPlayer({ year }: { year: string }) {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [notice, setNotice] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, ExamPaperAnswerDraft>>({});
  // Keep completed items while a failed submission is retried on this screen.
  const completed = useRef(new Map<string, ExamPaperQuestionResult>());
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const busy = reading || submitting;
  const [submitNotice, setSubmitNotice] = useState<string | undefined>();
  const [results, setResults] = useState<ExamPaperQuestionResult[] | null>(null);
  const unsaved = useRef(new Set<string>());
  const [aiOverview, setAiOverview] = useState(false);
  const notices = useRef(new Map<string,string>());
  const [overallSummary, setOverallSummary] = useState<string>('');
  const [overallAdvice, setOverallAdvice] = useState<string>('');

  useEffect(() => {
    if (authLoading || !user) {
      return;
    }

    completed.current = new Map();
    notices.current.clear();
    unsaved.current.clear();
    setResults(null);
    setSubmitNotice(undefined);
    setCurrentIndex(0);
    let active = true;
    setLoading(true);
    Promise.all([fetchExamQuestions(), Promise.resolve(loadExamPaperDrafts(user.id, year))])
      .then(([payload, storedDrafts]) => {
        if (!active) {
          return;
        }
        const yearQuestions = getExamQuestionsByYear(payload.questions, year);
        setQuestions(yearQuestions);
        setDrafts(storedDrafts);
        setNotice(payload.notice);
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setQuestions([]);
        setDrafts({});
        setNotice('연도별 기출문제를 불러오는 중 오류가 발생했습니다.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      completed.current = new Map();
    };
  }, [authLoading, user?.id, year]);

  const currentQuestion = questions[currentIndex] ?? null;
  const currentDraft = currentQuestion
    ? drafts[currentQuestion.id] ?? { questionId: currentQuestion.id, userAnswer: '', answerImages: [] }
    : null;

  function updateDraft(questionId: string, nextDraft: ExamPaperAnswerDraft) {
    completed.current.delete(questionId);
    setDrafts(current => ({ ...current, [questionId]: nextDraft }));
    if (user && saveExamPaperDraft(user.id, year, nextDraft)) unsaved.current.delete(questionId);
    else unsaved.current.add(questionId);
  }

  async function submitExamPaper() {
    if (!user || questions.length === 0 || submitting) {
      return;
    }

    const progress = completed.current;
    setSubmitting(true);
    setSubmitNotice(undefined);

    try {
      const nextResults: ExamPaperQuestionResult[] = [];

      for (const [index, question] of questions.entries()) {
        if (completed.current !== progress) return;
        const saved = progress.get(question.id);
        if (saved) {
          nextResults.push(saved);
          continue;
        }
        const draft = drafts[question.id] ?? { questionId: question.id, userAnswer: '', answerImages: [] };
        const graded = await gradeExamAnswer({
          questionText: question.question_text,
          correctAnswer: question.answer_text,
          explanationText: question.explanation_text,
          userAnswer: draft.userAnswer,
          answerImages: draft.answerImages,
        });

        if (completed.current !== progress) return;
        const savedAttempt = await recordExamAttempt(
          user.id,
          question,
          summarizeDraftAnswer(draft.userAnswer, draft.answerImages),
          graded.result,
          { ...graded.metadata, rawGradingResult: { ...graded.metadata.rawGradingResult, paperYear: year } },
        );

        if (completed.current !== progress) return;
        if (savedAttempt.notice && graded.result.resultStatus !== 'SKIPPED') {
          notices.current.set(question.id, savedAttempt.notice);
        } else {
          notices.current.delete(question.id);
        }
        const item: ExamPaperQuestionResult = {
          questionId: question.id,
          index: index + 1,
          userAnswer: draft.userAnswer,
          answerImages: draft.answerImages,
          scoring: graded.result,
          details: graded.details,
          metadata: graded.metadata,
        };
        progress.set(question.id, item);
        nextResults.push(item);
      }

      if (completed.current !== progress) return;
      const overview = buildExamPaperOverview(year, questions, nextResults);
      const aiSummary = await summarizeExamPaperWithAi({
        year,
        score: overview.score,
        questionResults: nextResults.map((item) => ({
          index: item.index,
          details: item.details,
          scoring: item.scoring,
        })),
      });

      if (completed.current !== progress) return;
      progress.clear();
      setResults(nextResults);
      setAiOverview(Boolean(aiSummary?.summary?.trim()));
      setOverallSummary(aiSummary?.summary?.trim() || overview.summary);
      setOverallAdvice(aiSummary?.advice?.trim() || overview.advice);
      clearExamPaperDrafts(user.id, year);
      setSubmitNotice(`총 ${overview.totalCount}문제 중 ${overview.submittedCount}문제를 채점했습니다. ` + [...new Set(notices.current.values())].join(' '));
    } catch (error) {
      if (completed.current !== progress) return;
      setSubmitNotice(error instanceof Error ? error.message : '연도별 기출 채점에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleReviewSaved(question: ExamQuestion) {
    setQuestions((current) => current.map((item) => (item.id === question.id ? { ...item, ...question } : item)));
  }

  const hasAnswer = (id: string) => Boolean(drafts[id]?.userAnswer.trim() || drafts[id]?.answerImages.length);
  const count = questions.filter(q => hasAnswer(q.id)).length;
  const overview = results ? buildExamPaperOverview(year, questions, results) : null;
  const header = <header className="nb-top"><div>
    <button disabled={busy} onClick={() => navigate('/exam-notes')}><NotebookIcon name="close"/>시험 종료</button>
    <strong>{year}년 기출 {results ? '결과' : ''}</strong>
    {!results && !!questions.length && <span>작성 {count} / {questions.length}</span>}
  </div></header>;
  if (loading || authLoading || !currentQuestion || !currentDraft) return <div className="nb nb-study">{header}
    <main className="nb-narrow" role="status">{loading || authLoading ? '시험지를 불러오는 중…' : notice || '응시할 수 있는 문항이 없습니다.'}</main>
  </div>;

  function move(index: number) {
    setCurrentIndex(index);
    window.scrollTo(0,0);
  }

  return <div className="nb nb-study">
    {header}
    {results && overview ? <main className="nb-wide nb-paper nb-results">
      <h1>{year}년 기출 · 환산 {overview.score}점</h1>
      <small>학습용 환산 점수입니다. 문항과 모범답안 길이에 따라 가중치를 적용합니다.</small>
      <p className="nb-notice" role="status">{submitNotice}</p>
      <section>
        <h2>{aiOverview ? 'AI 총평' : '기본 총평'}</h2>
        <p>{overallSummary}</p>
        <p>{overallAdvice}</p>
      </section>
      <section className="nb-breakdown">
        <h2>문항별 결과</h2>
        {results.map((item,i) => <details key={item.questionId}>
          <summary>{i+1}. {questions[i].section_title || questions[i].chapter_title}
            <Status status={item.scoring.resultStatus}/> {item.scoring.resultStatus !== 'SKIPPED' && item.scoring.score+'점'}
          </summary>
          <div className="nb-question"><RichTextContent value={formatExamText(questions[i].question_text)}/></div>
          <ExamResultPanel question={questions[i]} result={item.scoring} metadata={item.metadata} details={item.details}
            userAnswer={summarizeDraftAnswer(item.userAnswer, item.answerImages)}/>
        </details>)}
      </section>
      <button className="nb-primary" onClick={() => navigate('/exam-notes')}>기출노트로 돌아가기</button>
    </main> :
    <main className="nb-wide nb-test">
      <aside className="nb-summary">
        <div><h2>문항 이동</h2><small>실선은 작성, 점선은 미작성, 남색은 현재 문항입니다.</small></div>
        <div className="nb-numbers">
          {questions.map((q,i) => <button key={q.id} disabled={busy} aria-current={currentIndex === i ? 'step' : undefined}
            data-filled={hasAnswer(q.id)} aria-label={i+1+'번 '+(hasAnswer(q.id) ? '작성' : '미작성')} onClick={() => move(i)}>{i+1}</button>)}
        </div>
        <div className="nb-track"><i style={{width: count*100/questions.length+'%'}}/></div>
      </aside>
      <section className="nb-paper nb-pane">
        {notice && <p className="nb-notice">{notice}</p>}
        {unsaved.current.size > 0 && <p role="alert" className="nb-notice">임시 저장 공간이 부족하거나 사용할 수 없습니다. 시험을 종료하면 작성한 답안이 사라질 수 있습니다.</p>}
        <div className="nb-path">문항 {currentIndex+1} / {questions.length}<ExamReviewStatusBadge reviewStatus={currentQuestion.review_status}/></div>
        <h1>{currentQuestion.section_title || currentQuestion.chapter_title}</h1>
        <div className="nb-question"><RichTextContent value={formatExamText(currentQuestion.question_text)}/></div>
        <ExamReviewTools key={currentQuestion.id} question={currentQuestion} onSaved={handleReviewSaved}/>
        <div className="nb-write">
          <label htmlFor="answer">내 답안</label>
          <AnswerComposer onReadingChange={setReading} key={currentQuestion.id} answer={currentDraft.userAnswer} answerImages={currentDraft.answerImages} disabled={busy}
            onAnswerChange={userAnswer => updateDraft(currentQuestion.id, { ...currentDraft, userAnswer })}
            onImagesChange={answerImages => updateDraft(currentQuestion.id, { ...currentDraft, answerImages })}/>
        </div>
        <div className="nb-actions">
          <button className="nb-plain" disabled={busy || !currentIndex} onClick={() => move(currentIndex-1)}><NotebookIcon name="back"/>이전 문항</button>
          <button className="nb-plain" disabled={busy || currentIndex === questions.length-1} onClick={() => move(currentIndex+1)}>다음 문항<NotebookIcon name="next"/></button>
        </div>
        <div className="nb-actions">
          <small>모든 문항을 확인한 뒤 한 번에 제출해 주세요.</small>
          <button className="nb-primary" disabled={busy || !count} onClick={() => {
            if (window.confirm('작성 '+count+'개, 미작성 '+(questions.length-count)+'개입니다. 최종 제출하고 채점할까요?')) {
              window.scrollTo(0,0);
              void submitExamPaper();
            }
          }}>{submitting ? '채점 중…' : '최종 제출'}</button>
        </div>
        {submitNotice && <p className="nb-notice" role="alert">{submitNotice}</p>}
      </section>
    </main>}
  </div>;
}
