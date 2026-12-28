import { useRef, useState } from 'react';
import type { GradingMetadata, IssueReportType, ScoringResult, Standard } from '../types';
import { formatAnswerForDisplay, getStandardSourceRefText } from '../lib/standardDisplay';
import { readPreference } from '../lib/notebookPreferences';
import { RichTextContent } from './RichTextContent';
import { NotebookIcon } from './NotebookIcon';

const labels = { EXCELLENT: '우수', CORRECT: '정답', REVIEW: '복습', WRONG: '오답', SKIPPED: '건너뜀' };

function buildDetailFeedback(metadata: GradingMetadata | null) {
  const raw = metadata?.rawGradingResult;
  const ruleScore = raw && typeof raw === 'object' && 'ruleScore' in raw ? raw.ruleScore : null;

  if (!ruleScore || typeof ruleScore !== 'object') {
    return null;
  }

  const missingPoints =
    'missingPoints' in ruleScore && Array.isArray(ruleScore.missingPoints)
      ? ruleScore.missingPoints.map((item) => String(item).trim()).filter(Boolean)
      : [];
  const wrongConcepts =
    'detectedWrongConcepts' in ruleScore && Array.isArray(ruleScore.detectedWrongConcepts)
      ? ruleScore.detectedWrongConcepts.map((item) => String(item).trim()).filter(Boolean)
      : [];

  if (missingPoints.length === 0 && wrongConcepts.length === 0) {
    return null;
  }

  const missingText = (() => {
    if (missingPoints.length === 0) {
      return '';
    }

    if (missingPoints.length === 1) {
      return `${missingPoints[0]} 관련 설명을 확인해 보세요.`;
    }

    return `${missingPoints.slice(0, 2).join(', ')} 관련 설명을 확인해 보세요.`;
  })();
  const wrongConceptText =
    wrongConcepts.length > 0
      ? `${wrongConcepts.slice(0, 2).join(', ')}${wrongConcepts.length > 2 ? ' 등' : ''} 표현의 의미를 다시 확인해 보세요.`
      : '';

  return [missingText, wrongConceptText].filter(Boolean).join(' ');
}

export function ResultPanel({
  standard,
  userAnswer,
  result,
  metadata,
  onAddWrongNote,
  onReportIssue,
  onNext,
}: {
  standard: Standard;
  userAnswer: string;
  result: ScoringResult;
  metadata: GradingMetadata | null;
  onAddWrongNote: () => Promise<void> | void;
  onReportIssue: (reportType: IssueReportType, detail?: string) => Promise<string | void> | string | void;
  onNext: () => void;
}) {
  const examYears = standard.exam_years.length > 0;
  const canManualAdd = result.resultStatus === 'CORRECT' || result.resultStatus === 'EXCELLENT';
  const detailFeedback = result.resultStatus === 'SKIPPED' ? null : buildDetailFeedback(metadata);


  return (
    <>
      <section className="nb-score" aria-label="채점 결과">
        <div role="status">
          <strong data-result={result.resultStatus}>
            {canManualAdd && <NotebookIcon name="check" size={18}/>}
            {result.resultStatus === 'SKIPPED' ? '건너뜀' : result.score + '점 · ' + labels[result.resultStatus]}
          </strong>
          {metadata && result.resultStatus !== 'SKIPPED' &&
            <span>{metadata.gradingMethod === 'ai' ? 'AI 채점' : '규칙 채점'}</span>}
        </div>
        <div className="nb-feedback">
          <span className="nb-ribbon"><NotebookIcon name="check" size={18}/></span>
          <div>{result.reason}
            {detailFeedback && <p>{readPreference('highlight') ? <mark>{detailFeedback}</mark> : detailFeedback}</p>}
            {result.shouldRecommendReview && <small>복습 권장</small>}
          </div>
        </div>
        {metadata?.quota && <small>오늘 기준서 AI 채점 {metadata.quota.used} / {metadata.quota.limit}회 사용</small>}
        {metadata?.fallbackNotice && <small>{metadata.fallbackNotice}</small>}
      </section>
      <div className="nb-compare">
        <section>
          <h2>내 답안</h2>
          <RichTextContent value={userAnswer.trim() || '미응답'} />
        </section>
        <section>
          <h2>모범답안</h2>
          <RichTextContent value={formatAnswerForDisplay(standard.answer)} />
          <small>출처 · {getStandardSourceRefText(standard)}</small>
          {examYears && <small>출제 연도 · {standard.exam_years.join(', ')}</small>}
        </section>
      </div>
      <ResultActions onNext={onNext} onReportIssue={onReportIssue} onAddWrongNote={canManualAdd ? onAddWrongNote : undefined}/>
    </>
  );
}

export function ResultActions({ onNext, onReportIssue, onAddWrongNote }: {
  onNext: () => void;
  onReportIssue: (type: IssueReportType, detail?: string) => Promise<string | void> | string | void;
  onAddWrongNote?: () => Promise<void> | void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  return <div className="nb-actions">
    {onAddWrongNote && <button className="nb-plain" onClick={() => void onAddWrongNote()}>
      <NotebookIcon name="add" size={18}/>오답노트에 추가
    </button>}
    <button className="nb-plain" onClick={() => dialog.current?.showModal()}><NotebookIcon name="flag" size={18}/>이의제기</button>
    <button className="nb-primary" onClick={onNext}>다음 문제 <NotebookIcon name="next"/></button>
    <dialog className="nb-picker" ref={dialog} aria-labelledby="report-title">
      <div>
        <header><h2 id="report-title">이의제기</h2><button aria-label="닫기" onClick={() => dialog.current?.close()}><NotebookIcon name="close"/></button></header>
        <form className="nb-form" onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          setBusy(true);
          try {
            const reply = await onReportIssue(data.get('type') as IssueReportType, String(data.get('detail')));
            setNotice(reply || '신고가 접수되었습니다.');
            form.reset();
          } catch {
            setNotice('이의제기를 전송하지 못했습니다. 다시 시도해 주세요.');
          } finally {
            setBusy(false);
          }
        }}>
          <select name="type" aria-label="신고 사유" required defaultValue="">
            <option value="" disabled>사유를 선택하세요</option>
            <option value="QUESTION_AMBIGUOUS">문제가 애매함</option>
            <option value="ANSWER_INCORRECT">모범답안 오류</option>
            <option value="GRADING_INCORRECT">채점 오류</option>
          </select>
          <textarea name="detail" aria-label="추가 설명" placeholder="추가 설명 (선택)" rows={4}/>
          <button className="nb-primary" disabled={busy}>이의제기 제출</button>
          {notice && <p role="status">{notice}</p>}
        </form>
      </div>
    </dialog>
  </div>;
}
