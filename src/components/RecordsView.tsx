import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { getStudyPartTitle } from '../lib/partMeta';
import { Notebook, Status } from './Notebook';
import { NotebookIcon } from './NotebookIcon';
import { datedRows, dayKey, monthGrid, recordStats, sources, type Entry, type RecordRow, type Source } from './recordStats';
import './records.css';

interface Props {
  entries?: Entry[];
  notice?: string;
  failed?: boolean;
  retry: () => void;
  busy: boolean;
  remove: (row?: Entry) => void;
}

const time = new Intl.DateTimeFormat('ko-KR',{ timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23' });
const monthLabel = (month:string) => month.slice(0,4)+'년 '+Number(month.slice(5))+'월';
const dayLabel = (day:string) => Number(day.slice(5,7))+'월 '+Number(day.slice(8))+'일';
const number = (n:number) => n.toLocaleString('ko-KR');
const levels = [0,1,3,6,10];
const intensity = (count:number) => levels.filter(min => min <= count).length-1;

function replay(row: Entry) {
  const standard = row.source === '기준서';
  const params = new URLSearchParams({mode:'select',partNo:String(row.part),chapterNo:String(row.chapter),
    [standard ? 'standardId' : 'questionId']:row.id});
  return (standard ? '/study/play?' : '/exam-notes/play?') + params;
}

function EmptyRecords({guest}: {guest:boolean}) {
  return <section className="nb-paper rec-empty">
    <svg aria-hidden="true" width="170" height="120" viewBox="0 0 170 120" fill="none">
      <g transform="rotate(-10 80 65)">
        <rect x="29" y="18" width="88" height="86" rx="10" fill="#dce7f5"/>
        <rect x="34" y="15" width="88" height="85" rx="9" fill="#173d7a"/>
        <path d="M47 16v83" stroke="#7597c7"/>
      </g>
      <g transform="rotate(6 99 60)">
        <rect x="53" y="18" width="83" height="86" rx="9" stroke="#bbcee4" strokeWidth="1.5" fill="white"/>
        <path d="M54 41h80M75 13v12m40-12v12" stroke="#91aac6" strokeWidth="3" strokeLinecap="round"/>
        {[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14].map(i => <rect key={i} x={64+i%5*13} y={51+Math.floor(i/5)*14}
          width="9" height="10" rx="2" fill={['#e8edf4','#8dcfc0','#178374','#e8edf4','#d5eee7'][i*3%7] || '#e8edf4'}/>)}
      </g>
      <circle cx="133" cy="88" r="17" fill="#147566" stroke="white" strokeWidth="3"/>
      <path d="m126 88 5 5 9-10" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    <h2>{guest ? '내 학습 기록을 한곳에서' : '첫 풀이부터 기록이 쌓여요'}</h2>
    <p>{guest ? '로그인하고 문제를 풀면 학습한 날짜와 단원별 정답률을 확인하고, 틀린 문제를 다시 풀 수 있어요.'
      : '기준서나 기출을 풀고 나면 이곳에서 내 답안과 채점 결과를 다시 볼 수 있어요.'}</p>
    <div><Link className="nb-primary" to={guest ? '/login' : '/'}>{guest ? '로그인' : '학습 시작'}<NotebookIcon name="next" size={17}/></Link>
      <Link className="nb-plain" to={guest ? '/' : '/exam-notes'}>{guest ? '학습노트 둘러보기' : '기출 풀기'}</Link></div>
  </section>;
}

type Scope = {day?:string; part?:number; review?:boolean};

function Activity({month,counts,selected,onDay,months,move}: {
  months:string[]; move:(month:string) => void;
  month:string; counts:Map<string,number>; selected?:string; onDay:(day:string) => void;
}) {
  const {offset,days} = monthGrid(month);
  const index = months.indexOf(month);
  const today = dayKey(Date.now());
  const [hover,setHover] = useState('');
  const focus = hover || selected;
  return <section className="nb-paper rec-calendar">
    <div className="rec-head">
      <div className="rec-month">
        <button aria-label="이전 학습 월" disabled={index===months.length-1} onClick={() => move(months[index+1])}><NotebookIcon name="right" size={17}/></button>
        <h2 aria-live="polite">{monthLabel(month)}</h2>
        <button aria-label="다음 학습 월" disabled={index===0} onClick={() => move(months[index-1])}><NotebookIcon name="right" size={17}/></button>
      </div>
      <span>학습일 <b>{days.filter(day => counts.has(day)).length}일</b></span>
    </div>
    <div className="rec-grid">
      {'월화수목금토일'.split('').map(w => <span key={w}>{w}</span>)}
      {days.map((day,index) => {
        const count = counts.get(day) ?? 0;
        return <button key={day} style={index ? undefined : {gridColumnStart:offset+1}}
          disabled={!count} aria-label={dayLabel(day)+' 풀이 '+count+'회'} aria-pressed={day===selected}
          aria-current={day===today ? 'date' : undefined} data-level={intensity(count)} data-future={day>today}
          onFocus={() => setHover(day)} onBlur={() => setHover('')} onMouseEnter={() => setHover(day)}
          onMouseLeave={() => setHover('')} onClick={() => onDay(day)}>{index+1}</button>;
      })}
    </div>
    <footer><span>{focus && counts.has(focus) ? dayLabel(focus)+' · '+counts.get(focus)+'회' : '학습한 날짜를 눌러 보세요'}</span>
      <div aria-label="풀이 횟수에 따른 색 농도">적음{levels.map(n => <i key={n} data-level={intensity(n)} title={n ? n+'회 이상' : '0회'}/>)}많음</div>
    </footer>
  </section>;
}

function Attempt({row,busy,remove,review}: {row:RecordRow;review?:boolean} & Pick<Props,'busy'|'remove'>) {
  return <details className="rec-attempt">
    <summary>
      <time dateTime={row.date}>{row.day.slice(review ? 2 : 5).replace(/-/g,'.')} <span>{time.format(new Date(row.date))}</span></time>
      <div><span>{[row.source,row.context].filter(Boolean).join(' · ')}</span><strong>{row.title}</strong></div>
      <div className="rec-result"><Status status={row.status}/>{row.score != null && <b>{row.score}점</b>}</div>
      <NotebookIcon name="right" size={16}/>
    </summary>
    <div className="rec-answer">
      <h3>내 답안{row.method && <span> · {row.method==='ai' ? 'AI' : '규칙'} 채점</span>}</h3><p>{row.answer?.trim() || '저장된 답안이 없습니다.'}</p>
      {row.feedback && <><h3>채점 의견</h3><p>{row.feedback}</p></>}
      <div>{row.part && row.chapter ? <Link className="nb-plain" to={replay(row)}>다시 풀기<NotebookIcon name="next" size={16}/></Link> : <span>현재 이용 불가</span>}
        {row.source==='기준서' && <button className="nb-plain" disabled={busy} onClick={() => remove(row)}>기록 삭제</button>}</div>
    </div>
  </details>;
}

export function RecordsView({entries,notice,failed,busy,retry,remove}: Props) {
  const {user} = useAuth();
  const all = useMemo(() => datedRows(entries ?? []),[entries]);
  const months = useMemo(() => [...new Set(all.map(r => r.day.slice(0,7)))],[all]);
  const [selected,setPeriod] = useState('');
  const [calendarMonth,setCalendarMonth] = useState('');
  const period = months.includes(selected) ? selected : '';
  const month = period || (months.includes(calendarMonth) ? calendarMonth : months[0]) || dayKey(Date.now()).slice(0,7);
  const periodLabel = period ? monthLabel(period) : '전체 기간';
  const stats = useMemo(() => recordStats(all,period),[all,period]);
  const [scope,setScope] = useState<Scope>({});
  const [source,setSource] = useState<Source>('전체');
  const [status,setStatus] = useState('');
  const [limit,setLimit] = useState(10);
  const list = useRef<HTMLElement>(null);
  const target = stats.queue[0];
  const records = scope.review ? stats.queue.map(item => item.row) : stats.rows;
  const filtered = records.filter(r => (!scope.day || scope.day===r.day) && (!scope.part || scope.part===r.part)
    && (source==='전체' || source===r.source) && (!status || r.status===status));
  const scopeTitle = scope.review ? '다시 풀 문항 · 전체 기간' : scope.day ? dayLabel(scope.day)
    : scope.part ? scope.part+'편 '+getStudyPartTitle(scope.part) : periodLabel;

  function select(next:Scope, jump=true) {
    setScope(next);
    setLimit(10);
    setSource('전체');
    setStatus('');
    if (jump) requestAnimationFrame(() => {
      list.current?.focus({preventScroll:true});
      list.current?.scrollIntoView({block:'start'});
    });
  }

  function change(value:string) {
    setPeriod(value);
    if (value) setCalendarMonth(value);
    select({},false);
  }

  return <Notebook active="/records">
    <main className="rec">
      <header className="rec-head">
        <h1>기록노트</h1>
        {!!months.length && <div className="rec-period">
          <select aria-label="학습 기간" value={period} onChange={e => change(e.target.value)}>
            <option value="">전체 기간</option>
            {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <NotebookIcon name="right" size={15}/>
        </div>}
      </header>
      {notice && <p role="status" className="nb-notice">{notice} <button onClick={retry}>다시 불러오기</button></p>}
      {!entries ? <p role="status">기록을 불러오는 중…</p> : failed ? null : !all.length ? <EmptyRecords guest={!!user?.isGuest}/> : <>
        {user?.isGuest && <p className="nb-notice">기록을 계정에 저장하려면 <Link to="/login">로그인</Link>해 주세요.</p>}
        <div className="rec-panels">
          <section className="nb-paper rec-stats" aria-label={periodLabel+' 학습 요약'} aria-live="polite">
            <div><span>총 풀이</span><strong>{number(stats.count)}<em>회</em></strong></div>
            <div><span>정답률</span><strong>{stats.rate}<em>%</em></strong></div>
            <div title="이전에 틀리거나 복습이 필요했던 문항 중 선택 기간에 다시 맞힌 뒤 정답을 유지한 문항"><span>다시 맞힌 문항</span><strong>{number(stats.recovered)}<em>개</em></strong></div>
          </section>
          <Activity key={month} month={month} months={months} counts={stats.days}
            move={next => { if (period) change(next); else { setCalendarMonth(next); if (scope.day) select({},false); } }}
            selected={scope.day} onDay={day => select(scope.day===day ? {} : {day})}/>
          <section className="nb-paper rec-parts">
            <div className="rec-head"><h2>단원별 정답률</h2><span>정답 / 풀이</span></div>
            {stats.parts.map(p => <button disabled={!p.count} key={p.part} aria-pressed={scope.part===p.part}
              onClick={() => select(scope.part===p.part ? {} : {part:p.part})}>
              <span className="rec-no">{String(p.part).padStart(2,'0')}</span>
              <span>{getStudyPartTitle(p.part)}</span>
              <span className="nb-track" aria-hidden="true"><i style={{width:(p.rate ?? 0)+'%'}}/></span>
              <b>{p.rate==null ? '—' : p.rate+'%'}</b><span>{p.count ? p.correct+' / '+p.count : '미풀이'}</span>
            </button>)}
          </section>
          {target && <aside className="rec-review">
            <span><NotebookIcon name="notes" size={23}/></span>
            <div><button onClick={() => select({review:true})}>다시 풀 문항 {stats.queue.length}개{period && <small>전체 기간</small>}<NotebookIcon name="right" size={14}/></button>
              <p>{target.row.title} <span>· {target.misses>1 ? target.misses+'회 연속 복습 필요' : target.row.status==='REVIEW' ? '복습 필요' : '오답'}</span></p></div>
            <Link to={replay(target.row)} className="nb-primary">다시 풀기<NotebookIcon name="next" size={16}/></Link>
          </aside>}
        </div>
        <section className="nb-paper rec-log" tabIndex={-1} ref={list} aria-label="풀이 기록">
          <div className="rec-head"><h2>풀이 기록 <span aria-live="polite">{number(filtered.length)}건</span></h2>
            {(scope.day || scope.part || scope.review || status || source!=='전체') &&
              <button className="nb-plain" onClick={() => select({},false)}>필터 초기화</button>}</div>
          <div className="rec-subhead">
            <button onClick={() => select({},false)} disabled={!Object.keys(scope).length}>{scopeTitle}{!!Object.keys(scope).length && <NotebookIcon name="close" size={13}/>}</button>
            <div>
              <select value={source} aria-label="풀이 유형" onChange={e => {setSource(e.target.value as Source); setLimit(10);}}>
                {sources.map(s => <option key={s} value={s}>{s==='전체' ? '유형 전체' : s}</option>)}
              </select>
              <select value={status} aria-label="채점 결과" onChange={e => {setStatus(e.target.value); setLimit(10);}}>
                <option value="">결과 전체</option><option value="WRONG">오답</option><option value="REVIEW">복습 필요</option>
                <option value="CORRECT">정답</option><option value="EXCELLENT">우수</option>
              </select>
            </div>
          </div>
          {filtered.slice(0,limit).map((r,i) => <div key={r.source+r.key}>
            {!period && !scope.day && !scope.review && r.day.slice(0,7)!==filtered[i-1]?.day.slice(0,7) &&
              <h3 className="rec-divider">{monthLabel(r.day.slice(0,7))}</h3>}
            <Attempt row={r} review={scope.review} busy={busy} remove={remove}/>
          </div>)}
          {!filtered.length && <div className="rec-none">조건에 맞는 풀이가 없습니다. <button className="nb-plain" onClick={() => select({},false)}>필터 초기화</button></div>}
          {limit<filtered.length && <button className="nb-plain rec-more" onClick={() => setLimit(limit+10)}>더 보기 · {filtered.length-limit}건 남음</button>}
        </section>
        {all.some(r => r.source==='기준서') && <details className="rec-manage"><summary>기준서 기록 관리</summary>
          <button disabled={busy} className="nb-plain" onClick={() => remove()}>모든 기간의 기준서 기록 삭제</button></details>}
      </>}
    </main>
  </Notebook>;
}
