import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import '../styles/notebook.css';
import '../styles/notebook-extra.css';

export function AccountForm({ signup=false, children }: { signup?: boolean; children: ReactNode }) {
  return <main className="nb nb-auth">
    <section>
      <header>
        <h1><img src="/favicon.svg" alt="" width="40" height="40"/>AuditNote</h1>
        <p>공인회계사 2차 회계감사 서술형 학습노트</p>
      </header>
      <div className="nb-paper nb-pane">
        <nav className="nb-tabs">
          <Link to="/login" aria-current={!signup ? 'page' : undefined}>로그인</Link>
          <Link to="/signup" aria-current={signup ? 'page' : undefined}>회원가입</Link>
        </nav>
        {children}
      </div>
    </section>
  </main>;
}

export function PasswordInput({ signup=false, value, onChange }: {
  signup?: boolean; value: string; onChange: (v: string) => void;
}) {
  const [visible,setVisible] = useState(false);
  return <div>
    <label htmlFor="password">비밀번호</label>
    <div className="nb-password">
      <input id="password" type={visible ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'}
        value={value} onChange={e => onChange(e.target.value)} required/>
      <button type="button" className="nb-plain" aria-pressed={visible} onClick={() => setVisible(v => !v)}>{visible ? '숨기기' : '보기'}</button>
    </div>
  </div>;
}
