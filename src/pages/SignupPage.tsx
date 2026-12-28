import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { supabaseDisabledMessage } from '../lib/supabase';
import { AccountForm, PasswordInput } from '../components/AccountForm';

export function SignupPage() {
  const { user, signUp, supabaseEnabled } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [fullName, setFullName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user && !user.isGuest) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);

    if (!fullName.trim() || !birthDate.trim() || !gender.trim()) {
      setSubmitting(false);
      setError('이름, 생년월일, 성별을 모두 입력해 주세요.');
      return;
    }

    const result = await signUp(email, password, nickname, fullName, birthDate, gender);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    if (result.needsEmailConfirmation) {
      setNotice(result.message ?? '이메일 인증이 필요합니다. 메일함을 확인해 주세요.');
      return;
    }

    navigate('/', { replace: true });
  }

  return <AccountForm signup>
    <form className="nb-form" onSubmit={handleSubmit}>
      {!supabaseEnabled && <p className="nb-notice">{supabaseDisabledMessage}</p>}
      <label>이메일<input type="email" value={email} autoComplete="email" required onChange={e => setEmail(e.target.value)}/></label>
      <label>닉네임<input value={nickname} autoComplete="nickname" onChange={e => setNickname(e.target.value)}/></label>
      <PasswordInput signup value={password} onChange={setPassword}/>
      <label>이름<input value={fullName} autoComplete="name" required onChange={e => setFullName(e.target.value)}/></label>
      <label>생년월일<input type="date" value={birthDate} required onChange={e => setBirthDate(e.target.value)}/></label>
      <label>성별<select value={gender} required onChange={e => setGender(e.target.value)}>
        <option value="">선택</option><option>남성</option><option>여성</option>
      </select></label>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="nb-error">{error}</p>}
      <button className="nb-primary" type="submit" disabled={submitting}>{submitting ? '가입 중…' : supabaseEnabled ? '회원가입' : '샘플 계정 만들기'}</button>
    </form>
  </AccountForm>;
}
