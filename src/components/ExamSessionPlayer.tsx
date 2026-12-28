import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { summarizeAnswerInput } from '../lib/answerImages';
import { gradeExamAnswer } from '../lib/examGrading';
import { listLatestExamWrongAttempts, loadLatestExamAttemptMap, recordExamAttempt } from '../lib/examAttempts';
import { fetchExamQuestions, formatExamText } from '../lib/examQuestions';
import { submitIssueReport } from '../lib/issueReports';
import { useAuth } from '../lib/auth';
import type { AnswerImage, ExamAttempt, ExamGradingPayload, ExamQuestion, GradingMetadata, ScoringResult } from '../types';
import { AnswerComposer } from './AnswerComposer';
import { ExamReviewStatusBadge, ExamReviewTools } from './ExamReviewTools';
import { ExamResultPanel } from './ExamResultPanel';
import { RichTextContent } from './RichTextContent';
import { NotebookIcon } from './NotebookIcon';
import { Status } from './Notebook';

function pickSequentialQuestion(
  questions: ExamQuestion[],
  preferredQuestionId?: string | null,
  excludeQuestionId?: string | null,
) {
  if (questions.length === 0) {
    return null;
  }

  if (excludeQuestionId) {
    const currentIndex = questions.findIndex((item) => item.id === excludeQuestionId);
    if (currentIndex >= 0) {
      return questions[currentIndex + 1] ?? null;
    }
  }

  if (!excludeQuestionId && preferredQuestionId) {
    const preferred = questions.find((item) => item.id === preferredQuestionId);
    if (preferred) {
      return preferred;
    }
  }

  return questions[0] ?? null;
}

function pickRandomQuestion(questions: ExamQuestion[], preferredQuestionId?: string | null, excludeQuestionId?: string | null) {
  if (questions.length === 0) {
    return null;
  }

  if (!excludeQuestionId && preferredQuestionId) {
    const preferred = questions.find((item) => item.id === preferredQuestionId);
    if (preferred) {
      return preferred;
    }
  }

  const pool = excludeQuestionId ? questions.filter((item) => item.id !== excludeQuestionId) : questions;
  if (pool.length === 0) {
    return questions[0] ?? null;
  }

  const index = Math.floor(Math.random() * pool.length);
  return pool[index] ?? pool[0] ?? null;
}

export function ExamSessionPlayer({
  mode,
  partNo,
  chapterNo,
  preferredQuestionId,
  excludeSolved,
  wrongStatuses,
}: {
  mode?: 'RANDOM' | 'SELECT' | 'WRONG_NOTE';
  partNo?: number | null;
  chapterNo?: number | null;
  preferredQuestionId?: string | null;
  excludeSolved?: boolean;
  wrongStatuses?: Array<'WRONG' | 'REVIEW'>;
}) {
  const { user, usingDemo, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | undefined>();
  const [submitNotice, setSubmitNotice] = useState<string | undefined>();
  const [current, setCurrent] = useState<ExamQuestion | null>(null);
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<ScoringResult | null>(null);
  const [details, setDetails] = useState<ExamGradingPayload | null>(null);
  const [gradingMetadata, setGradingMetadata] = useState<GradingMetadata | null>(null);
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const busy = reading || submitting;
  const [latestAttempt, setLatestAttempt] = useState<ExamAttempt | null>(null);
  const [answerImages, setAnswerImages] = useState<AnswerImage[]>([]);

  const [position, setPosition] = useState('');

  async function loadQuestion(excludeQuestionId?: string | null) {
    if (!user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setResult(null);
    setDetails(null);
    setGradingMetadata(null);
    setAnswer('');
    setAnswerImages([]);
    setSubmitNotice(undefined);
    setLatestAttempt(null);

    try {
      const [questionsPayload, latestAttemptMap] = await Promise.all([fetchExamQuestions(partNo, chapterNo), loadLatestExamAttemptMap(user.id)]);
      let nextQuestion: ExamQuestion | null = null;
      const solvedQuestionIds = new Set(
        [...latestAttemptMap.entries()]
          .filter(([, attempt]) => attempt.result_status === 'CORRECT' || attempt.result_status === 'EXCELLENT')
          .map(([questionId]) => questionId),
      );
      const baseQuestions =
        excludeSolved && mode !== 'SELECT'
          ? questionsPayload.questions.filter((item) => !solvedQuestionIds.has(item.id))
          : questionsPayload.questions;

      if (mode === 'WRONG_NOTE') {
        const wrongItems = await listLatestExamWrongAttempts(user.id, wrongStatuses);
        const wrongIds = new Set(wrongItems.map((item) => item.latestAttempt.question_id));
        const candidates = baseQuestions.filter((item) => wrongIds.has(item.id));
        nextQuestion = pickRandomQuestion(candidates, preferredQuestionId, excludeQuestionId);
      } else if (mode === 'SELECT') {
        nextQuestion = pickSequentialQuestion(questionsPayload.questions, preferredQuestionId, excludeQuestionId);
      } else {
        nextQuestion = pickRandomQuestion(baseQuestions, preferredQuestionId, excludeQuestionId);
      }

      setNotice(questionsPayload.notice);
      setPosition(mode === 'SELECT' && nextQuestion
        ? (baseQuestions.findIndex(q => q.id === nextQuestion.id)+1) + ' / ' + baseQuestions.length
        : '');
      setCurrent(nextQuestion);
      setLatestAttempt(nextQuestion ? latestAttemptMap.get(nextQuestion.id) ?? null : null);
    } catch {
      setCurrent(null);
      setNotice('기출문제를 불러오는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authLoading) {
      return;
    }
    void loadQuestion();
  }, [authLoading, chapterNo, excludeSolved, mode, partNo, preferredQuestionId, user?.id]);

  useEffect(() => { window.scrollTo(0,0); }, [current?.id, result]);

  async function submitAnswer(submittedAnswer: string, submittedImages: AnswerImage[]) {
    if (!user || !current || submitting) {
      return;
    }

    setSubmitting(true);
    setSubmitNotice(undefined);

    try {
      const payload = await gradeExamAnswer({
        questionText: current.question_text,
        correctAnswer: current.answer_text,
        explanationText: current.explanation_text,
        userAnswer: submittedAnswer,
        answerImages: submittedImages,
      });

      const normalizedAnswer = summarizeAnswerInput(submittedAnswer, submittedImages);
      const outcome = await recordExamAttempt(user.id, current, normalizedAnswer, payload.result, payload.metadata);
      setResult(payload.result);
      setDetails(payload.details);
      setGradingMetadata(payload.metadata);
      setSubmitNotice(payload.result.resultStatus === 'SKIPPED' ? undefined : outcome.notice);
      if (payload.result.resultStatus !== 'SKIPPED') {
        setLatestAttempt({
          id: outcome.attempt?.id ?? 'local',
          user_id: user.id,
          question_id: current.id,
          user_answer: normalizedAnswer,
          score: payload.result.score,
          result_status: payload.result.resultStatus,
          grading_method: payload.metadata.gradingMethod,
          grading_model: payload.metadata.gradingModel,
          ai_summary: payload.result.reason,
          raw_grading_result: payload.metadata.rawGradingResult,
          created_at: new Date().toISOString(),
        });
      }
    } catch (error) {
      setSubmitNotice(error instanceof Error ? error.message : '기출문제 채점에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSkip() {
    if (!current) {
      return;
    }

    setAnswer('');
    setAnswerImages([]);
    await submitAnswer('', []);
  }

  async function handleReportIssue(reportType: 'QUESTION_AMBIGUOUS' | 'ANSWER_INCORRECT' | 'GRADING_INCORRECT', detail?: string) {
    if (!user || !current || !result) {
      return '신고 대상을 찾지 못했습니다.';
    }

    const payload = await submitIssueReport(user.id, 'EXAM', current.id, reportType, result.resultStatus, detail);
    return payload.notice;
  }

  function handleReviewSaved(question: ExamQuestion) {
    setCurrent((existing) => (existing?.id === question.id ? { ...existing, ...question } : existing));
  }

  const back = mode === 'WRONG_NOTE' ? '/wrong-notes' : '/exam-notes';
  const years = current?.exam_years.join(', ');
  const header = <header className="nb-top"><div>
    <button disabled={busy} onClick={() => navigate(back)}><NotebookIcon name="close"/>학습 종료</button>
    <span>{years ? years+'년 기출' : '기출노트'}{position && ' · '+position}</span>
  </div></header>;
  if (authLoading || loading || !current) return <div className="nb nb-study">{header}
    <main className="nb-task nb-paper" role="status">
      {authLoading || loading ? '기출문제를 불러오는 중…' : <>
        <h1>{mode === 'WRONG_NOTE' ? '남은 기출 오답이 없습니다.' : '이 범위에 남은 문항이 없습니다.'}</h1>
        {notice && <p className="nb-notice">{notice}</p>}
        <button className="nb-primary" onClick={() => navigate(back)}>목록으로 돌아가기</button>
      </>}
    </main>
  </div>;

  const body = <RichTextContent value={formatExamText(current.question_text)}/>;
  return <div className="nb nb-study">
    {header}
    <main className={'nb-wide ' + (result ? 'nb-paper nb-results' : 'nb-split')}>
      <section id="question" className={result ? '' : 'nb-paper nb-pane'}>
        <div className="nb-path">
          <span>{current.part_no}편 › {current.chapter_no}장 {current.chapter_title.replace(/^제?\d+장\s*/, '')}</span>
          <ExamReviewStatusBadge reviewStatus={current.review_status}/>
        </div>
        <h1>{current.section_title || '기출문제'}{current.problem_no ? ' · 문제 '+current.problem_no : ''}</h1>
        {!result && latestAttempt && <small>직전 결과 <Status status={latestAttempt.result_status}/></small>}
        {notice && !result && <p className="nb-notice">{notice}</p>}
        {result ? <details><summary>문제 다시 보기</summary>{body}</details> :
          <div className="nb-question">{body}</div>}
        <ExamReviewTools question={current} onSaved={handleReviewSaved}/>
      </section>
      {result && details ?
        <ExamResultPanel question={current} result={result} details={details} metadata={gradingMetadata}
          userAnswer={summarizeAnswerInput(answer,answerImages)}
          onReportIssue={handleReportIssue} onNext={() => void loadQuestion(current.id)}/> :
        <section className="nb-paper nb-pane nb-write">
          <label htmlFor="answer">내 답안</label>
          <AnswerComposer onReadingChange={setReading} answer={answer} answerImages={answerImages} disabled={busy}
            placeholder="물음이 여러 개라면 번호를 구분해 작성해 주세요."
            onAnswerChange={setAnswer} onImagesChange={setAnswerImages}/>
          <div className="nb-actions">
            <button className="nb-plain" onClick={() => document.getElementById('question')?.scrollIntoView()}>문제 보기</button>
            <button className="nb-plain" disabled={busy} onClick={() => void handleSkip()}>건너뛰기</button>
            <button className="nb-primary" disabled={busy || (!answer.trim() && !answerImages.length)}
              onClick={() => void submitAnswer(answer, answerImages)}>{submitting ? '채점 중…' : usingDemo ? '규칙 채점' : 'AI 채점'}</button>
          </div>
        </section>}
      {submitNotice && <p className="nb-notice" role="status">{submitNotice}</p>}
    </main>
  </div>;
}
