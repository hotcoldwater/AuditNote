import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Notebook, Status } from './Notebook';
import { NotebookIcon } from './NotebookIcon';
import { BarChart } from './BarChart';
import { LineChart } from './LineChart';
import { useAuth } from '../lib/auth';
import { clearStudyHistory, deleteStudyAttempt, listStudyAttempts, listUserStandardStats } from '../lib/attempts';
import { fetchActiveStandards } from '../lib/standards';
import { listWrongNotes, resolveWrongNote } from '../lib/wrongNotes';
import { listExamAttempts, listLatestExamWrongAttempts } from '../lib/examAttempts';
import { fetchExamQuestions } from '../lib/examQuestions';
import { getStudyPartTitle, getOrderedStudyParts } from '../lib/partMeta';
import { buildDashboardStats } from '../lib/stats';
import type { DashboardStats, ExamQuestion, Standard } from '../types';

type Source = '전체' | '기준서' | '기출' | '연도별 시험';
interface Entry {
  key: string;
  id: string;
  source: Source;
  context: string;
  title: string;
  part?: number | null;
  chapter?: number | null;
  status: string;
  score?: number | null;
  date: string;
  method?: string | null;
  count?: number;
}

const stamp = new Intl.DateTimeFormat('ko-KR',{ timeZone:'Asia/Seoul', month:'long', day:'numeric' });
const calendar = new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' });
export function recentCount(dates: string[], now = new Date()) {
  const today = calendar.format(now);
  const first = calendar.format(now.getTime()-6*86400000);
  return dates.filter(value => {
    const day = calendar.format(new Date(value));
    return day >= first && day <= today;
  }).length;
}

function standardInfo(id: string, s?: Standard) {
  return { id, source:'기준서' as const, title:s?.title || '기준서 문항', part:s?.part_no, chapter:s?.chapter_no,
    context:s?.part_no ? s.part_no+'편 '+getStudyPartTitle(s.part_no) : '' };
}

function examInfo(id: string, q?: ExamQuestion, year?: unknown) {
  const paper = typeof year === 'string' && /^\d{4}$/.test(year);
  return { id, source:paper ? '연도별 시험' as const : '기출' as const, part:q?.part_no, chapter:q?.chapter_no,
    title:[q?.section_title || q?.chapter_title || '기출문제', q?.problem_no && '문제 '+q.problem_no].filter(Boolean).join(' · '),
    context:paper ? year+'년' : q?.exam_years?.length ? q.exam_years.join(', ')+'년' : '' };
}

async function loadHistory(userId: string, wrong: boolean) {
  const [standards, questions, stats, notes] = await Promise.all([
    fetchActiveStandards(), fetchExamQuestions(), listUserStandardStats(userId), listWrongNotes(userId,!wrong)
  ]);
  const study = new Map(standards.standards.map(s => [s.id,s]));
  const exams = new Map(questions.questions.map(q => [q.id,q]));
  const rows: Entry[] = [];
  let dashboard: DashboardStats | undefined;
  if (wrong) {
    const latest = new Map(stats.map(s => [s.standard_id,s.last_score]));
    for (const n of notes) {
      if (n.is_resolved) continue;
      rows.push({ ...standardInfo(n.standard_id,study.get(n.standard_id)), key:n.id, date:n.last_attempted_at || n.created_at,
        status:n.note_status ?? 'WRONG', score:latest.get(n.standard_id), count:n.wrong_count });
    }
    for (const {latestAttempt:a,wrongCount} of await listLatestExamWrongAttempts(userId)) {
      rows.push({ ...examInfo(a.question_id,exams.get(a.question_id)), key:a.id, date:a.created_at,
        status:a.result_status, score:a.score, count:wrongCount });
    }
  } else {
    const [attempts, examAttempts] = await Promise.all([listStudyAttempts(userId), listExamAttempts(userId)]);
    dashboard = buildDashboardStats(standards.standards, attempts, stats, notes);
    for (const a of [...attempts,...examAttempts]) {
      if (a.result_status === 'SKIPPED') continue;
      const info = 'standard_id' in a ? standardInfo(a.standard_id,study.get(a.standard_id))
        : examInfo(a.question_id,exams.get(a.question_id),a.raw_grading_result?.paperYear);
      rows.push({ ...info, key:a.id, date:a.created_at, status:a.result_status, score:a.score, method:a.grading_method });
    }
  }
  return { rows:rows.sort((a,b) => Date.parse(b.date)-Date.parse(a.date)), dashboard,
    notice:[standards.notice, questions.notice].filter(Boolean).join(' ') };
}

function accuracy(rows: Entry[]) {
  const right = rows.filter(r => r.status === 'CORRECT' || r.status === 'EXCELLENT').length;
  return rows.length ? Math.round(right*100/rows.length) : 0;
}

export function HistoryNotebook({ wrong=false, initial='전체' }: { wrong?: boolean; initial?: Source }) {
  const { user } = useAuth();
  const [source,setSource] = useState<Source>(initial);
  const [status,setStatus] = useState('');
  const [limit,setLimit] = useState(15);
  const [data,setData] = useState<Awaited<ReturnType<typeof loadHistory>>>();
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [reload,setReload] = useState(0);
  useEffect(() => {
    if (!user) return;
    let active = true;
    setData(undefined);
    loadHistory(user.id,wrong).then(value => { if (active) setData(value); }).catch(() => {
      if (active) setData({ rows:[], dashboard:undefined, notice:'기록을 불러오지 못했습니다.' });
    });
    return () => { active = false; };
  }, [user?.id,wrong,reload]);

  const rows = data?.rows ?? [];
  const filtered = rows.filter(r => (source === '전체' || source === r.source) && (!status || r.status === status));
  const standards = rows.filter(r => r.source === '기준서').length;
  const dashboard = data?.dashboard;
  const types: Source[] = ['전체','기준서','기출'];
  if (!wrong) types.push('연도별 시험');
  const title = wrong ? '오답노트' : '기록노트';

  function replay(r: Entry) {
    const study = r.source === '기준서';
    const query = new URLSearchParams({ [study ? 'standardId' : 'questionId']: r.id });
    if (wrong) {
      query.set('scope',status.toLowerCase() || 'all');
      return (study ? '/wrong/play?' : '/wrong/exam/play?') + query;
    }
    query.set('mode','select');
    query.set('partNo',String(r.part));
    query.set('chapterNo',String(r.chapter));
    return (study ? '/study/play?' : '/exam-notes/play?') + query;
  }

  async function remove(row?: Entry) {
    if (!user || busy) return;
    const message = wrong ? '이 기준서를 오답노트에서 제외할까요?' : row ?
      '기준서 풀이 1건을 삭제하고 통계와 오답 횟수를 다시 계산할까요?' :
      '기준서 풀이를 모두 삭제하고 진도와 자동 오답 기록을 초기화할까요? 삭제한 기록은 복구할 수 없습니다. 기출 기록은 유지됩니다.';
    if (!window.confirm(message)) return;
    setBusy(true);
    try {
      if (wrong && row) await resolveWrongNote(user.id,row.id);
      else setNotice((row ? await deleteStudyAttempt(user.id,row.key) : await clearStudyHistory(user.id)).notice);
      setReload(n => n+1);
    } catch {
      setNotice('변경을 저장하지 못했습니다.');
    } finally { setBusy(false); }
  }

  const target = filtered.find(r => r.part && r.chapter);
  return <Notebook active={wrong ? '/wrong-notes' : '/records'}>
    <main className="nb-index nb-history">
      <section className="nb-summary">
        <h1>{title}</h1>
        {!data ? <p role="status">기록을 불러오는 중…</p> : wrong ? <>
          <div><strong>복습 필요 · 오답 {rows.length}개</strong><small>기준서 {standards} · 기출 {rows.length-standards}</small></div>
          {target ? <Link className="nb-primary" to={replay(target)}>오답 바로 풀기<NotebookIcon name="next"/></Link> :
            <Link className="nb-primary" to="/">학습노트로 가기</Link>}
        </> : <div className="nb-counts">
          <span>총 풀이<strong>{rows.length}개</strong></span>
          <span>평균 정답률<strong>{rows.length ? accuracy(rows)+'%' : '—'}</strong></span>
          <span>최근 7일<strong>{recentCount(rows.map(r => r.date))}개</strong></span>
        </div>}
        {user?.isGuest && <small>기록을 계정에 저장하려면 로그인해 주세요. <Link to="/login">로그인</Link></small>}
        {(notice || data?.notice) && <p role="status" className="nb-notice">{notice || data?.notice}
          {!rows.length && <button onClick={() => setReload(n => n+1)}>다시 시도</button>}</p>}
      </section>
      {!wrong && !!rows.length && <section className="nb-summary nb-parts">
        <h2>단원별 정답률</h2>
        {getOrderedStudyParts().map(part => {
          const group = rows.filter(r => r.part === part);
          return !group.length ? null : <div key={part}>
            <strong>{String(part).padStart(2,'0')}　{getStudyPartTitle(part)}</strong>
            <small>{group.length}문항 · 정답률 {accuracy(group)}%</small>
            <div className="nb-track"><i style={{width:accuracy(group)+'%'}}/></div>
          </div>;
        })}
      </section>}
      <section className="nb-paper nb-history-list">
        {!wrong && <h2>최근 풀이 기록</h2>}
        <div className="nb-filters">
          <div className="nb-tabs">{types.map(type => <button key={type} aria-pressed={type === source}
            onClick={() => { setSource(type); setLimit(15); }}>{type}</button>)}</div>
          <select value={status} aria-label="결과 상태" onChange={e => {setStatus(e.target.value); setLimit(15);}}>
            <option value="">상태 전체</option><option value="WRONG">오답만</option><option value="REVIEW">복습 필요만</option>
            {!wrong && <><option value="CORRECT">정답만</option><option value="EXCELLENT">우수만</option></>}
          </select>
        </div>
        {data && !filtered.length && <p>{rows.length ? '조건에 맞는 문항이 없습니다.' : wrong ? '다시 풀 문항이 없습니다.' : '문제를 풀면 여기에 기록이 쌓입니다.'}</p>}
        {filtered.slice(0,limit).map(r => <article key={r.source+r.key} className="nb-entry">
          {wrong && <span className="nb-ribbon">{r.part ? String(r.part).padStart(2,'0') : '–'}</span>}
          <div>
            <small>{[stamp.format(new Date(r.date)),r.source,r.context,r.method === 'ai' ? 'AI 채점' : r.method ? '규칙 채점' : ''].filter(Boolean).join(' · ')}</small>
            <strong>{r.title}</strong>
            <div className="nb-meta"><Status status={r.status}/>{r.score != null && r.score+'점'}{!!r.count && ' · 누적 '+r.count+'회'}</div>
          </div>
          <div className="nb-entry-links">
            {r.part && r.chapter ? <Link className="nb-plain" to={replay(r)}>다시 쓰기<NotebookIcon name="right" size={14}/></Link> : <small>현재 이용 불가</small>}
            {r.source === '기준서' && <button disabled={busy} className="nb-plain" onClick={() => void remove(r)}>{wrong ? '복습 완료' : '기록 삭제'}</button>}
          </div>
        </article>)}
        {filtered.length > limit && <button className="nb-plain" onClick={() => setLimit(v => v+15)}>더 보기 ({filtered.length-limit})</button>}
      </section>
      {!wrong && !!standards && dashboard && <details className="nb-paper nb-analysis">
        <summary>기준서 상세 분석 및 기록 관리</summary>
        <h2>최근 7일</h2>
        <LineChart data={dashboard.recent7Days.map(i => ({label:i.date.slice(5),value:i.count,caption:i.count+'회'}))}/>
        <h2>점수 분포</h2>
        <BarChart data={dashboard.scoreDistribution.map(i => ({label:i.label,value:i.count,displayValue:i.count+'회'}))}/>
        <h2>난이도별 정답률</h2>
        <BarChart data={dashboard.levelAccuracy.map(i => ({label:i.label,value:i.accuracyRate,displayValue:i.accuracyRate+'%'}))}/>
        {dashboard.frequentWrongStandards.filter(i => i.wrongCount >= 2).map(i =>
          <p key={i.standardId}>{i.standardTitle} · 오답 {i.wrongCount}회</p>)}
        <button disabled={busy} className="nb-plain" onClick={() => void remove()}>기준서 기록 전체 삭제</button>
      </details>}
    </main>
  </Notebook>;
}
