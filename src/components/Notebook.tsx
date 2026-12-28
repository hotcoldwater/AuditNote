import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { NotebookIcon } from './NotebookIcon';
import '../styles/notebook.css';
import '../styles/notebook-extra.css';

const links = [
  ['/', 'study', '학습노트'],
  ['/exam-notes', 'exam', '기출노트'],
  ['/wrong-notes', 'notes', '오답노트'],
  ['/records', 'chart', '기록노트'],
  ['/admin-notes', 'admin', '관리노트'],
] as const;

function percent(count: number, total: number) {
  return total ? count * 100 / total : 0;
}

export function Notebook({ active, children }: { active: string; children: ReactNode }) {
  const { user } = useAuth();
  const isGuest = user?.isGuest;
  return (
    <div className="nb nb-home">
      <header className="nb-top">
        <div>
          <Link to="/" className="nb-brand"><img src="/favicon.svg" alt="" width="32" height="32" />AuditNote</Link>
          <nav aria-label="주 메뉴">
            {links.filter(([path]) => path !== '/admin-notes' || user?.isAdmin).map(([path, icon, label]) => (
              <Link key={path} to={path} aria-current={active === path ? 'page' : undefined}>
                <NotebookIcon name={icon}/>{label}
              </Link>
            ))}
          </nav>
          <Link className="nb-profile" to={isGuest ? '/login' : '/settings'}>
            <NotebookIcon name="user" size={17}/><span>{isGuest ? '로그인' : user?.nickname || '내 설정'}</span>
          </Link>
        </div>
      </header>
      {children}
    </div>
  );
}

export type ProgressItem = { part: number; title: string; total: number; done: number; correct: number };

export function NotebookIndex({ items, notice, onStart, onRetry, exam }: {
  items: ProgressItem[] | null;
  notice?: string;
  onStart: () => void;
  onRetry: () => void;
  exam?: boolean;
}) {
  const total = items?.reduce((v, x) => v + x.total, 0) ?? 0;
  const done = items?.reduce((v, x) => v + x.done, 0) ?? 0;
  return (
    <Notebook active={exam ? '/exam-notes' : '/'}>
      <main className="nb-index">
        <section className="nb-summary">
          <div>
            <h1>{exam ? '기출노트' : '학습노트'}</h1>
            <div className="nb-count" aria-live="polite">
              {items === null ? '진도를 불러오는 중…' : total ?
                <><strong>전체 진도 {Math.round(percent(done,total))}%</strong> · {total}개 중 {done}개 풀이</> : '학습할 문항이 없습니다.'}
            </div>
            <div className="nb-track" aria-hidden="true"><i style={{ width: percent(done,total)+'%' }}/></div>
          </div>
          <button className="nb-primary" disabled={!total} onClick={onStart}>학습 시작 <NotebookIcon name="next"/></button>
          {notice && <p className="nb-notice">{notice} {!total && <button onClick={onRetry}>다시 시도</button>}</p>}
          <p className="nb-intro">{exam ? '단원별로 연습하거나 연도별 시험을 골라 한 번에 채점해 보세요.' : '기준서를 떠올려 문장으로 써 보세요. 채점 후 모범답안과 비교하며 빠뜨린 요건을 확인할 수 있어요.'}</p>
        </section>
        <section className="nb-paper nb-toc">
          <div className="nb-legend">
            <h2>{exam ? '기출 단원 목차' : '회계감사 기준서 목차'}</h2>
            <div><span>정답</span><span>복습·오답</span><span>미풀이</span></div>
          </div>
          {items?.map(({part,title,correct,done: solved,total: count}) =>
            <Link key={part} className="nb-row" to={count ? (exam ? '/exam-notes/play' : '/study/play')+'?mode=part&partNo='+part : (exam ? '/exam-notes?setup=1' : '/study/setup')} aria-label={title+' · '+solved+'개 풀이, '+correct+'개 정답. '+(count ? '이 편 풀기' : '학습 설정')}>
              <span className="nb-ribbon">{String(part).padStart(2,'0')}</span>
              <div>
                <div className="nb-row-title"><strong>{title}</strong><span>{solved}/{count}</span></div>
                <div className="nb-track" aria-hidden="true">
                  <i style={{ width: percent(correct,count)+'%' }}/>
                  <i style={{ width: percent(solved-correct,count)+'%' }}/>
                </div>
              </div>
              <span className="nb-rate">정답률 <b>{solved ? Math.round(percent(correct,solved))+'%' : '—'}</b></span>
            </Link>
          )}
        </section>
      </main>
    </Notebook>
  );
}

export function TaskHeader({ back, label, children }: { back: string; label: string; children: ReactNode }) {
  return <header className="nb-top nb-back"><div>
    <Link to={back}><NotebookIcon name="back"/>{label}</Link>
    <strong>{children}</strong>
  </div></header>;
}

export function Status({ status }: { status?: string | null }) {
  const labels: Record<string,string> = { EXCELLENT: '우수', CORRECT: '정답', REVIEW: '복습 필요', WRONG: '오답', SKIPPED: '건너뜀' };
  return <span className="nb-status" data-result={status}>{labels[status ?? ''] || '미풀이'}</span>;
}
