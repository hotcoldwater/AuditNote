import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { gradeAnswer } from '../lib/aiGrading';
import { recordStudyOutcome, loadUserStandardStatsMap } from '../lib/attempts';
import { useAuth } from '../lib/auth';
import { submitIssueReport } from '../lib/issueReports';
import { pickRandomWrongStandard, pickWeightedRandomStandard } from '../lib/questionPicker';
import { summarizeAnswerInput } from '../lib/answerImages';
import { getStandardLocationLines } from '../lib/standardDisplay';
import { fetchActiveStandards, sortStandardsForStudySequence } from '../lib/standards';
import { manuallyAddWrongNote, listWrongNotes } from '../lib/wrongNotes';
import type { AnswerImage, GradingMetadata, ScoringResult, Standard, StudyMode, UserStandardStats } from '../types';
import { AnswerComposer } from './AnswerComposer';
import { ResultPanel } from './ResultPanel';
import { NotebookIcon } from './NotebookIcon';
import '../styles/notebook.css';

const statusLabel = { EXCELLENT: '우수', CORRECT: '정답', WRONG: '오답', REVIEW: '복습', SKIPPED: '건너뜀' };

export function SessionPlayer({
  mode,
  partNo,
  chapterNo,
  preferredStandardId,
  examOnly,
  excludeSolved,
  unplayed = false,
  wrongStatuses,
}: {
  mode: StudyMode;
  unplayed?: boolean;
  partNo?: number | null;
  chapterNo?: number | null;
  preferredStandardId?: string | null;
  examOnly?: boolean;
  excludeSolved?: boolean;
  wrongStatuses?: Array<'WRONG' | 'REVIEW'>;
}) {
  const { user, usingDemo, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | undefined>();
  const [submitNotice, setSubmitNotice] = useState<string | undefined>();
  const [current, setCurrent] = useState<Standard | null>(null);
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<ScoringResult | null>(null);
  const [gradingMetadata, setGradingMetadata] = useState<GradingMetadata | null>(null);
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const busy = reading || submitting;
  const [currentHistory, setCurrentHistory] = useState<UserStandardStats | null>(null);
  const [answerImages, setAnswerImages] = useState<AnswerImage[]>([]);

  const [position, setPosition] = useState('');
  const seen = useRef(new Set<string>());
  useEffect(() => { window.scrollTo(0, 0); }, [current?.id, result]);

  function pickSequentialStandard(
    standards: Standard[],
    nextPreferredStandardId?: string | null,
    excludeStandardId?: string | null,
  ) {
    if (standards.length === 0) {
      return null;
    }

    if (excludeStandardId) {
      const currentIndex = standards.findIndex((item) => item.id === excludeStandardId);
      if (currentIndex >= 0) {
        return standards[currentIndex + 1] ?? null;
      }
    }

    if (nextPreferredStandardId) {
      const preferred = standards.find((item) => item.id === nextPreferredStandardId);
      if (preferred) {
        return preferred;
      }
    }

    return standards[0] ?? null;
  }

  async function loadQuestion(excludeStandardId?: string | null) {
    if (!user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setPosition('');
    if (!excludeStandardId) seen.current.clear();
    else if (unplayed) seen.current.add(excludeStandardId);
    setResult(null);
    setGradingMetadata(null);
    setAnswer('');
    setAnswerImages([]);
    setSubmitNotice(undefined);
    setCurrentHistory(null);

    try {
      const statsMap = await loadUserStandardStatsMap(user.id);

      if (mode === 'WRONG_NOTE') {
        const [standardsPayload, wrongNotes] = await Promise.all([fetchActiveStandards(), listWrongNotes(user.id, false, wrongStatuses)]);

        const wrongIds = new Set(wrongNotes.filter((item) => !item.is_resolved).map((item) => item.standard_id));
        const candidates = standardsPayload.standards.filter((item) => wrongIds.has(item.id));
        const nextStandard = pickRandomWrongStandard(candidates, excludeStandardId ? undefined : preferredStandardId, excludeStandardId);
        setNotice(standardsPayload.notice);
        setCurrent(nextStandard);
        setCurrentHistory(nextStandard ? statsMap.get(nextStandard.id) ?? null : null);
        setAnswer('');
        setAnswerImages([]);
      } else if (mode === 'SELECT') {
        const standardsPayload = await fetchActiveStandards(unplayed ? undefined : partNo);
        const chapterStandards = sortStandardsForStudySequence(
          standardsPayload.standards.filter((item) => unplayed
            ? item.is_active && !seen.current.has(item.id) && !statsMap.get(item.id)?.attempt_count
            : item.chapter_no === chapterNo),
        );
        const nextStandard = pickSequentialStandard(chapterStandards, preferredStandardId, excludeStandardId);
        if (nextStandard) setPosition(unplayed ? '남은 문항 ' + chapterStandards.length + '개'
          : '문항 ' + (chapterStandards.indexOf(nextStandard) + 1) + ' / ' + chapterStandards.length);
        setNotice(standardsPayload.notice);
        setCurrent(nextStandard);
        setCurrentHistory(nextStandard ? statsMap.get(nextStandard.id) ?? null : null);
        setAnswer('');
        setAnswerImages([]);
      } else {
        const standardsPayload = await fetchActiveStandards(mode === 'PART' ? partNo : undefined);
        let candidates = examOnly
          ? standardsPayload.standards.filter((item) => Array.isArray(item.exam_years) && item.exam_years.length > 0)
          : standardsPayload.standards;
        if (excludeSolved) {
          candidates = candidates.filter((item) => {
            const stat = statsMap.get(item.id);
            return stat?.last_result_status !== 'CORRECT' && stat?.last_result_status !== 'EXCELLENT';
          });
        }
        const nextStandard = pickWeightedRandomStandard(candidates, statsMap, excludeStandardId);
        setNotice(standardsPayload.notice);
        setCurrent(nextStandard);
        setCurrentHistory(nextStandard ? statsMap.get(nextStandard.id) ?? null : null);
        setAnswer('');
        setAnswerImages([]);
      }
    } catch {
      setCurrent(null);
      setCurrentHistory(null);
      setAnswer('');
      setAnswerImages([]);
      setNotice('문제 조회 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authLoading) {
      return;
    }
    void loadQuestion();
  }, [authLoading, unplayed, chapterNo, examOnly, excludeSolved, mode, partNo, preferredStandardId, user?.id]);

  if (authLoading) {
    return <div className="nb nb-study" role="status">사용자 정보를 확인하는 중…</div>;
  }

  async function submitAnswer(submittedAnswer: string, submittedImages: AnswerImage[]) {
    if (!user || !current || submitting) {
      return;
    }

    setSubmitting(true);
    setSubmitNotice(undefined);

    try {
      const { result: scoring, metadata } = await gradeAnswer({
        title: current.title,
        correctAnswer: current.answer,
        userAnswer: submittedAnswer,
        answerImages: submittedImages,
        requiredKeywords: current.required_keywords,
        optionalKeywords: current.optional_keywords,
        wrongConcepts: current.wrong_concepts,
      });

      const outcome = await recordStudyOutcome(user.id, current, submittedAnswer, scoring, mode, metadata);
      setResult(scoring);
      setGradingMetadata(metadata);
      setSubmitNotice(scoring.resultStatus === 'SKIPPED' ? '건너뛴 답안은 기록에 저장되지 않습니다.' : outcome.notice);
    } catch (error) {
      setSubmitNotice(error instanceof Error ? error.message : 'AI채점에 실패했습니다. 잠시 후 다시 시도해 주세요.');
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

  async function handleManualWrongNote() {
    if (!user || !current) {
      return;
    }

    const note = await manuallyAddWrongNote(user.id, current.id);
    setSubmitNotice(note ? '오답노트에 추가했습니다.' : '게스트 모드에서는 오답노트가 저장되지 않습니다.');
  }

  async function handleReportIssue(reportType: 'QUESTION_AMBIGUOUS' | 'ANSWER_INCORRECT' | 'GRADING_INCORRECT', detail?: string) {
    if (!user || !current || !result) {
      return '신고 대상을 찾지 못했습니다.';
    }

    const payload = await submitIssueReport(user.id, 'STUDY', current.id, reportType, result.resultStatus, detail);
    return payload.notice;
  }

  const header = (
    <header className="nb-top">
      <div>
        <button onClick={() => navigate(mode === 'WRONG_NOTE' ? '/wrong-notes' : '/')} disabled={busy}><NotebookIcon name="close" />학습 종료</button>
        <span>{current?.part_no && !loading ? current.part_no + '편 · ' : ''}{position || (mode === 'WRONG_NOTE' ? '오답노트' : '학습노트')}</span>
      </div>
    </header>
  );

  if (loading || !current) {
    return (
      <div className="nb nb-study">
        {header}
        <main className="nb-paper nb-task" role="status">
          {loading ? '문제를 불러오는 중…' : <>
            {notice && <p className="nb-notice">{notice}</p>}
            <h1>{unplayed ? '이번 학습을 마쳤습니다.' : mode === 'WRONG_NOTE'
              ? '오답노트에 풀 문제가 없습니다.' : mode === 'SELECT' ? '이 장의 학습을 마쳤습니다.' : '출제 가능한 문제가 없습니다.'}</h1>
            <button className="nb-primary" onClick={() => navigate('/study/setup')}>학습 범위 설정</button>
            <button className="nb-plain" onClick={() => navigate('/')}>학습노트로 돌아가기</button>
          </>}
        </main>
      </div>
    );
  }

  return (
    <div className="nb nb-study">
      {header}
      <main className="nb-paper nb-task">
        {!result && notice && <p className="nb-notice">{notice}</p>}
        <header>
          <div className="nb-path">
            <span>{getStandardLocationLines(current).join('  ›  ') || '기준서 학습'}</span>
            <b>Lv.{current.level}</b>
          </div>
          <h1>{current.title}</h1>
          {!result && currentHistory?.last_result_status &&
            <small>직전 결과 · {statusLabel[currentHistory.last_result_status]}</small>}
        </header>
        {!result ? (
          <div className="nb-write">
            <label htmlFor="answer">내 답안</label>
            <AnswerComposer onReadingChange={setReading}
              answer={answer}
              answerImages={answerImages}
              onAnswerChange={setAnswer}
              onImagesChange={setAnswerImages}
              disabled={busy}
              placeholder="기억나는 내용을 문장으로 적어 보세요"
            />
            <div className="nb-actions">
              <button className="nb-plain" onClick={() => void handleSkip()} disabled={busy}>건너뛰기</button>
              <button className="nb-primary" onClick={() => void submitAnswer(answer, answerImages)}
                disabled={busy || (!answer.trim() && !answerImages.length)}>
                {submitting ? '채점 중…' : usingDemo ? '규칙 채점' : 'AI 채점'}
              </button>
            </div>
          </div>
        ) : (
          <ResultPanel
            standard={current}
            userAnswer={summarizeAnswerInput(answer, answerImages)}
            result={result}
            metadata={gradingMetadata}
            onAddWrongNote={handleManualWrongNote}
            onReportIssue={handleReportIssue}
            onNext={() => void loadQuestion(current.id)}
          />
        )}
        {submitNotice && <p role="status" className="nb-notice">{submitNotice}</p>}
      </main>
    </div>
  );
}
