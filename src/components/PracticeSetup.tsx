import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { readPreference } from '../lib/notebookPreferences';
import { Status, TaskHeader } from './Notebook';
import { NotebookIcon } from './NotebookIcon';

export interface PracticeItem {
  id: string;
  part: number;
  partTitle: string;
  chapter: number;
  chapterTitle: string;
  title: string;
  level?: number;
  years: string[];
  status?: string | null;
}

export function matchingItems(items: PracticeItem[], examOnly: boolean, excludeSolved: boolean) {
  return items.filter(item => (!examOnly || item.years.length) &&
    (!excludeSolved || (item.status !== 'CORRECT' && item.status !== 'EXCELLENT')));
}

export function PracticeSetup({ items, years, notice, onRetry }: {
  items: PracticeItem[] | null;
  years?: { year: string; questionCount: number }[];
  notice?: string;
  onRetry: () => void;
}) {
  const exam = !!years;
  const navigate = useNavigate();
  const [mode, setMode] = useState('random');
  const [part, setPart] = useState<number>();
  const [chapter, setChapter] = useState<number>();
  const [examOnly, setExamOnly] = useState(false);
  const [exclude, setExclude] = useState(false);
  const direct = mode === 'select';
  const rows = direct ? items ?? [] : matchingItems(items ?? [], examOnly, exclude);
  const parts = [...new Set(rows.map(r => r.part))].sort((a,b) => a-b);
  const inPart = rows.filter(r => r.part === part);
  const chapters = [...new Set(inPart.map(r => r.chapter))].sort((a,b) => a-b);
  const selected = inPart.filter(r => r.chapter === chapter);
  const base = exam ? '/exam-notes/play?' : '/study/play?';
  const unplayed = items?.filter(r => !r.status).length ?? 0;
  const levels = readPreference('levels');

  function play(partNo?: number, id?: string) {
    if (direct && !id) return setPart(partNo);
    const params = new URLSearchParams({ mode: direct ? 'select' : partNo ? 'part' : 'random' });
    if (partNo !== undefined) params.set('partNo', String(partNo));
    if (id) {
      params.set('chapterNo', String(chapter));
      params.set(exam ? 'questionId' : 'standardId', id);
    } else {
      if (examOnly) params.set('examOnly', '1');
      if (exclude) params.set('excludeSolved', '1');
    }
    navigate(base + params);
  }

  return <div className="nb nb-study">
    <TaskHeader back={exam ? '/exam-notes' : '/'} label={exam ? '기출노트' : '학습노트'}>{exam ? '기출 학습 시작' : '학습 시작'}</TaskHeader>
    <main className="nb-narrow">
      <div className="nb-choices">
        {[
          ['random','무작위 풀이','선택한 범위에서 무작위로 바로 시작합니다.'],
          ['select','직접 선택',exam ? '편·장·기출문제를 골라 풉니다.' : '편·장·기준서를 골라 풉니다.'],
          ...(exam ? [['exam','연도별 시험','한 해의 문항을 풀고 한 번에 제출합니다.']] : [])
        ].map(([id,title,hint]) => <button key={id} aria-pressed={mode === id} onClick={() => {
          setMode(id); setPart(undefined); setChapter(undefined);
        }}><strong>{title}</strong><small>{hint}</small></button>)}
      </div>
      {mode === 'random' && <div className="nb-inline">
        {!exam && <label><input type="checkbox" checked={examOnly} onChange={e => setExamOnly(e.target.checked)}/>기출만</label>}
        <label><input type="checkbox" checked={exclude} onChange={e => setExclude(e.target.checked)}/>맞춘 항목 제외</label>
      </div>}
      {notice && <p className="nb-notice">{notice} {!items?.length && <button onClick={onRetry}>다시 시도</button>}</p>}
      {direct && part !== undefined && <div className="nb-inline">
        <button className="nb-plain" onClick={() => { setPart(undefined); setChapter(undefined); }}><NotebookIcon name="back"/>편 선택</button>
        <button className="nb-plain" onClick={() => setChapter(undefined)}>{inPart[0]?.partTitle}</button>
        {chapter !== undefined && <strong>› {selected[0]?.chapterTitle}</strong>}
      </div>}
      {!items ? <p role="status">문항을 불러오는 중…</p> : mode === 'exam' ?
        <section className="nb-paper nb-list" aria-label="시험 연도">
          {years?.map(({year,questionCount}) => <Link key={year} className="nb-row" to={base+'mode=exam&year='+encodeURIComponent(year)}>
            <strong>{year}년 기출</strong><span>{questionCount}문항</span><NotebookIcon name="right"/>
          </Link>)}
          {!years?.length && <p>응시할 수 있는 시험이 없습니다.</p>}
        </section> : !rows.length ? <p role="status">이 범위에 해당하는 문항이 없습니다.</p> :
        <section className="nb-paper nb-list" aria-label="학습 범위">
          {!direct && <button className="nb-row" onClick={() => play()}><b>전체</b><strong>전체 범위에서 시작</strong><span>{rows.length}문항</span></button>}
          {part === undefined ? parts.map(n => {
            const group = rows.filter(r => r.part === n);
            return <button key={n} className="nb-row" onClick={() => play(n)}>
              <span className="nb-ribbon">{String(n).padStart(2,'0')}</span><strong>{group[0].partTitle}</strong><span>{group.length}문항</span>
            </button>;
          }) : chapter === undefined ? chapters.map(n => {
            const group = inPart.filter(r => r.chapter === n);
            return <button key={n} className="nb-row" onClick={() => setChapter(n)}>
              <b>{n}장</b><strong>{group[0].chapterTitle.replace(/^제?\d+장\s*/, '')}</strong><span>{group.length}문항</span>
            </button>;
          }) : selected.map((r,i) => <button key={r.id} className="nb-row" onClick={() => play(part,r.id)}>
            <b>{i+1}</b><strong>{r.title}<small>{[levels && r.level && 'Lv.'+r.level, r.years.join(', ')].filter(Boolean).join(' · ')}</small></strong>
            <Status status={r.status}/>
          </button>)}
        </section>}
      {!exam && items && <div className="nb-inline">
        {!!unplayed && <Link className="nb-plain" to="/study/play?mode=select&unplayed=1">미풀이 순서대로 풀기 ({unplayed})</Link>}
        <Link className="nb-plain" to="/wrong-notes/haggeut">복습·오답 모아 보기</Link>
      </div>}
    </main>
  </div>;
}
