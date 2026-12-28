import type { ExamGradingPayload, ExamQuestion, GradingMetadata, IssueReportType, ScoringResult } from '../types';
import { formatExamText } from '../lib/examQuestions';
import { readPreference } from '../lib/notebookPreferences';
import { RichTextContent } from './RichTextContent';
import { ResultActions } from './ResultPanel';
import { NotebookIcon } from './NotebookIcon';
import { Status } from './Notebook';

export function ExamResultPanel({ question, userAnswer, result, details, metadata, onReportIssue, onNext }: {
  question: ExamQuestion;
  userAnswer: string;
  result: ScoringResult;
  details: ExamGradingPayload;
  metadata: GradingMetadata | null;
  onReportIssue?: (type: IssueReportType, detail?: string) => Promise<string | void>;
  onNext?: () => void;
}) {
  const skipped = result.resultStatus === 'SKIPPED';
  const missing = details.missingPoints.slice(0,2).join(' · ');
  return <>
    <section className="nb-score" aria-label="채점 결과">
      <div role="status">
        <strong data-result={result.resultStatus}>
          {!skipped && result.score + '점 · '}<Status status={result.resultStatus}/>
        </strong>
        {!skipped && metadata && <span>{metadata.gradingMethod === 'ai' ? 'AI 채점' : '규칙 채점'}</span>}
      </div>
      <div className="nb-feedback">
        <span className="nb-ribbon"><NotebookIcon name="check" size={16}/></span>
        <div>
          <p>{skipped ? '건너뛴 답안은 기록에 저장되지 않습니다.' : details.summary || result.reason}</p>
          {!!details.correctPoints.length && <p>잘 쓴 부분 · {details.correctPoints.join(' · ')}</p>}
          {missing && <p>빠뜨린 부분 · {readPreference('highlight') ? <mark>{missing}</mark> : missing}{details.missingPoints.length > 2 && ' · '+details.missingPoints.slice(2).join(' · ')}</p>}
          {!!details.wrongPoints.length && <p>수정할 부분 · {details.wrongPoints.join(' · ')}</p>}
          {details.advice && <small>{details.advice}</small>}
        </div>
      </div>
      {onNext && metadata?.quota && <small>오늘 기출 AI 채점 {metadata.quota.used} / {metadata.quota.limit}회 사용</small>}
      {metadata?.fallbackNotice && <small>{metadata.fallbackNotice}</small>}
    </section>
    <div className="nb-compare">
      <section><h2>내 답안</h2><RichTextContent value={userAnswer || '미응답'}/></section>
      <section><h2>모범답안</h2><RichTextContent value={formatExamText(details.modelAnswer || question.answer_text)}/>
        {question.source_page && <small>출처 · {question.source_page}쪽</small>}
      </section>
    </div>
    {question.explanation_text && <details><summary>해설 보기</summary><RichTextContent value={formatExamText(question.explanation_text)}/></details>}
    {onNext && onReportIssue && <ResultActions onReportIssue={onReportIssue} onNext={onNext}/>}
  </>;
}
