import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthSplash } from '../components/AuthSplash';
import { useAuth } from '../lib/auth';
import { supabaseDisabledMessage } from '../lib/supabase';
import { AccountForm, PasswordInput } from '../components/AccountForm';

export function LoginPage() {
  const { user, loading, signIn, supabaseEnabled, enterGuestMode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: { pathname: string; search?: string } } | null)?.from;
  const nextPath = from?.pathname?.startsWith('/') && !from.pathname.startsWith('//') ? from.pathname + (from.search || '') : '/';

  if (user && !user.isGuest) {
    return <Navigate to={nextPath} replace />;
  }

  if (loading) {
    return <AuthSplash description="로그인 상태와 저장된 세션을 확인하는 중입니다." />;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    const result = await signIn(email, password);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    navigate(nextPath, { replace: true });
  }

  return <AccountForm>
    <form className="nb-form" onSubmit={handleSubmit}>
      {!supabaseEnabled && <p className="nb-notice">{supabaseDisabledMessage}</p>}
      {error && <p className="nb-error" role="alert">{error}</p>}
      <label>이메일<input type="email" autoComplete="username" placeholder="이메일 주소" required={supabaseEnabled}
        value={email} onChange={e => setEmail(e.target.value)}/></label>
      <PasswordInput value={password} onChange={setPassword}/>
      <button className="nb-primary" type="submit" disabled={submitting}>{submitting ? '로그인 중…' : supabaseEnabled ? '로그인' : '샘플 모드 시작'}</button>
      <button type="button" className="nb-plain" disabled={submitting} onClick={() => {
        enterGuestMode();
        navigate('/', { replace:true });
      }}>게스트로 둘러보기</button>
      <small>AI 채점과 사진 답안은 로그인 후 이용할 수 있습니다.</small>
    </form>
  </AccountForm>;
}
