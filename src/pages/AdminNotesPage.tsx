import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExamReviewTools, ExamReviewStatusBadge } from '../components/ExamReviewTools';
import { Status } from '../components/Notebook';
import { RichTextContent } from '../components/RichTextContent';
import { useAuth } from '../lib/auth';
import { fetchExamQuestions, fetchExamQuestionsByIds, formatExamText } from '../lib/examQuestions';
import { listAdminIssueReports, updateIssueReportResolved } from '../lib/issueReports';
import { fetchActiveStandards, fetchStandardsByIds } from '../lib/standards';
import { getStandardSourceRefText } from '../lib/standardDisplay';
import type { ExamQuestion, IssueReport, Standard } from '../types';

type AdminTab = 'STUDY' | 'EXAM';

function reportTypeLabel(reportType: IssueReport['report_type']) {
  switch (reportType) {
    case 'QUESTION_AMBIGUOUS':
      return '문제가 애매함';
    case 'ANSWER_INCORRECT':
      return '답안이 이상함';
    case 'GRADING_INCORRECT':
      return '채점이 이상함';
    default:
      return reportType;
  }
}

function formatCreatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function AdminNotesPage() {
  const { user } = useAuth();
  const [catalog, setCatalog] = useState(true);
  const [tab, setTab] = useState<AdminTab>('STUDY');
  const [reports, setReports] = useState<IssueReport[]>([]);
  const [standardsMap, setStandardsMap] = useState<Record<string, Standard>>({});
  const [questionsMap, setQuestionsMap] = useState<Record<string, ExamQuestion>>({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setNotice(null);

      try {
        const items = await listAdminIssueReports();
        const studyIds = items.map((item) => item.standard_id).filter((item): item is string => Boolean(item));
        const examIds = items.map((item) => item.question_id).filter((item): item is string => Boolean(item));
        const [standardsPayload, examPayload] = await Promise.all([
          fetchStandardsByIds(studyIds),
          fetchExamQuestionsByIds(examIds),
        ]);

        if (cancelled) {
          return;
        }

        setReports(items);
        setStandardsMap(Object.fromEntries(standardsPayload.standards.map((item) => [item.id, item])));
        setQuestionsMap(Object.fromEntries(examPayload.questions.map((item) => [item.id, item])));
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message.trim() : '';
          setNotice(message ? `관리노트를 불러오는 중 오류가 발생했습니다. (${message})` : '관리노트를 불러오는 중 오류가 발생했습니다.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredReports = useMemo(() => reports.filter((item) => item.source_kind === tab), [reports, tab]);

  async function handleToggleResolved(reportId: string, nextResolved: boolean) {
    if (!user) {
      return;
    }

    setTogglingId(reportId);
    setNotice(null);

    try {
      await updateIssueReportResolved(reportId, nextResolved, user.id);
      setReports((current) =>
        current.map((item) =>
          item.id === reportId
            ? {
                ...item,
                is_resolved: nextResolved,
                resolved_at: nextResolved ? new Date().toISOString() : null,
                resolved_by: nextResolved ? user.id : null,
              }
            : item,
        ),
      );
    } catch {
      setNotice('수정완료 상태를 저장하지 못했습니다.');
    } finally {
      setTogglingId(null);
    }
  }

  return <div className="nb nb-study">
    <header className="nb-top"><div>
      <Link className="nb-brand" to="/"><img src="/favicon.svg" alt="" width="32" height="32"/>AuditNote <span>관리</span></Link>
      <Link to="/">학습 화면</Link>
    </div></header>
    <main className="nb-narrow nb-admin">
      <div className="nb-tabs">
        <button aria-pressed={catalog} onClick={() => setCatalog(true)}>문항 관리</button>
        <button aria-pressed={!catalog} onClick={() => setCatalog(false)}>이의제기함 {!loading && '('+reports.filter(r => !r.is_resolved).length+')'}</button>
      </div>
      {catalog ? <Catalog/> : <>
        <div className="nb-tabs">
          <button aria-pressed={tab === 'STUDY'} onClick={() => setTab('STUDY')}>기준서</button>
          <button aria-pressed={tab === 'EXAM'} onClick={() => setTab('EXAM')}>기출</button>
        </div>
        {notice && <p role="status" className="nb-notice">{notice}</p>}
        {loading ? <p>불러오는 중…</p> : !filteredReports.length && !notice && <p>접수된 신고가 없습니다.</p>}
        {filteredReports.map(report => {
          const standard = report.standard_id ? standardsMap[report.standard_id] : null;
          const question = report.question_id ? questionsMap[report.question_id] : null;
          return <article className="nb-summary" key={report.id}>
            <div>
              <small>{formatCreatedAt(report.created_at)} · {reportTypeLabel(report.report_type)} · {report.is_resolved ? '처리 완료' : '검토 대기'}</small>
              <h2>{standard?.title || question?.section_title || question?.chapter_title || '문항 정보 없음'}</h2>
              {report.result_status && <Status status={report.result_status}/>}
            </div>
            <RichTextContent value={report.detail?.trim() || '추가 설명 없음'}/>
            {standard && <details><summary>모범답안 · {getStandardSourceRefText(standard)}</summary><RichTextContent value={standard.answer}/></details>}
            {question && <details><summary>기출문제와 모범답안 · {question.chapter_title} {question.source_page}</summary>
              <RichTextContent value={formatExamText(question.question_text)}/><RichTextContent value={formatExamText(question.answer_text)}/>
            </details>}
            <button className="nb-primary" onClick={() => void handleToggleResolved(report.id,!report.is_resolved)} disabled={!!togglingId}>
              {togglingId === report.id ? '저장 중…' : report.is_resolved ? '처리 완료 해제' : '처리 완료'}
            </button>
          </article>;
        })}
      </>}
    </main>
  </div>;
}

function Catalog() {
  const [standards,setStandards] = useState<Standard[]>([]);
  const [questions,setQuestions] = useState<ExamQuestion[]>([]);
  const [query,setQuery] = useState('');
  const [limit,setLimit] = useState(20);
  const [notice,setNotice] = useState('문항을 불러오는 중…');
  useEffect(() => {
    let active = true;
    Promise.all([fetchActiveStandards(),fetchExamQuestions()]).then(([a,b]) => {
      if (!active) return;
      setStandards(a.standards);
      setQuestions(b.questions);
      setNotice([a.notice,b.notice].filter(Boolean).join(' '));
    }).catch(() => { if (active) setNotice('문항을 불러오지 못했습니다.'); });
    return () => { active = false; };
  },[]);
  const rows = [...standards,...questions].filter(r =>
    ('title' in r ? '기준서 '+r.title : '기출 '+r.exam_years.join(' ')+' '+r.section_title+' '+r.question_text).includes(query.trim()));
  return <>
    <div className="nb-form">
      <input type="search" placeholder="기준서 제목 또는 기출 연도·내용 검색" aria-label="문항 검색" value={query}
        onChange={e => { setQuery(e.target.value); setLimit(20); }}/>
    </div>
    {notice && <p className="nb-notice">{notice}</p>}
    <section className="nb-paper nb-catalog">
      {rows.slice(0,limit).map(r => <details key={r.id}>
        {'title' in r ? <>
          <summary><small>기준서 · {r.part_no}편 {r.chapter_no}장 · Lv.{r.level}</small>{r.title}</summary>
          <RichTextContent value={r.answer}/><small>{getStandardSourceRefText(r)}</small>
        </> : <>
          <summary><small>기출 · {r.exam_years.join(', ')} <ExamReviewStatusBadge reviewStatus={r.review_status}/></small>
            {r.section_title || r.chapter_title} {r.problem_no}
          </summary>
          <RichTextContent value={formatExamText(r.question_text)}/>
          <h2>모범답안</h2><RichTextContent value={formatExamText(r.answer_text)}/>
          <ExamReviewTools question={r} onSaved={next => setQuestions(prev => prev.map(q => q.id === next.id ? next : q))}/>
        </>}
      </details>)}
      {!rows.length && !notice && <p>일치하는 문항이 없습니다.</p>}
    </section>
    {limit < rows.length && <button className="nb-plain" onClick={() => setLimit(n => n+20)}>더 보기 ({rows.length-limit})</button>}
  </>;
}
