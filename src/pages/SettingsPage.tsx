import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { TaskHeader } from '../components/Notebook';
import { readPreference, savePreference, type Preference } from '../lib/notebookPreferences';

const preferences = [
  ['highlight','보완할 표현 강조','채점에서 빠뜨린 표현을 연한 노랑으로 표시합니다.'],
  ['levels','목록에서 난이도 표시','직접 선택 목록에 기준서 난이도를 함께 표시합니다.']
] as const;

export function SettingsPage() {
  const { user, signOut, updateNickname } = useAuth();
  const navigate = useNavigate();
  const [nickname, setNickname] = useState(user?.nickname ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNickname(user?.nickname ?? '');
  }, [user?.nickname]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (user?.isGuest) {
      setError(null);
      setNotice('게스트 모드에서는 개인정보를 저장할 수 없습니다.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);

    const result = await updateNickname(nickname);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    setNotice('닉네임을 저장했습니다.');
  }

  const [prefs,setPrefs] = useState(() => ({ highlight:readPreference('highlight'), levels:readPreference('levels') }));
  const [usage,setUsage] = useState<Record<string,number> | null>();
  useEffect(() => {
    if (!user || user.isGuest || user.isDemo || !supabase) return;
    let active = true;
    const today = new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Seoul' }).format(new Date());
    const query = supabase.from('grading_usage').select('kind,count').eq('user_id',user.id).eq('usage_day',today);
    Promise.resolve(query).then(({data,error}) => {
      if (active) setUsage(error ? null : Object.fromEntries((data ?? []).map(row => [row.kind,row.count])));
    }).catch(() => { if (active) setUsage(null); });
    return () => { active = false; };
  }, [user?.id]);

  function toggle(key: Preference) {
    if (!savePreference(key,!prefs[key])) return setError('브라우저에 설정을 저장할 수 없습니다.');
    setPrefs({ ...prefs, [key]:!prefs[key] });
  }

  return <div className="nb nb-study">
    <TaskHeader back="/" label="학습노트">설정</TaskHeader>
    <main className="nb-narrow">
      <section className="nb-summary">
        <h2>계정 정보</h2>
        <div><strong>{user?.nickname}</strong><small>{user?.isGuest ? '게스트' : user?.email} · {user?.isAdmin ? '관리자' : user?.isGuest ? '로그인 후 계정에 저장' : '일반 회원'}</small></div>
        {usage && <div>오늘 AI 채점 사용량<small>기준서 {usage.grade ?? 0}회 · 기출 {usage['grade-exam'] ?? 0}회 · 총평 {usage['grade-exam-summary'] ?? 0}회</small></div>}
        {usage === null && <small>오늘 사용량을 확인할 수 없습니다.</small>}
        {!user?.isGuest && <form onSubmit={handleSubmit} className="nb-form">
          <label>닉네임<input value={nickname} onChange={e => setNickname(e.target.value)} maxLength={24} required/></label>
          <button className="nb-primary" disabled={submitting || nickname === user?.nickname}>{submitting ? '저장 중…' : '닉네임 저장'}</button>
        </form>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert" className="nb-error">{error}</p>}
      </section>
      <section className="nb-summary">
        <h2>학습 환경</h2>
        {preferences.map(([key,title,hint]) => <label key={key} className="nb-option">
          <span>{title}<small>{hint}</small></span>
          <input type="checkbox" role="switch" checked={prefs[key]} onChange={() => toggle(key)}/>
        </label>)}
      </section>
      <section className="nb-summary"><h2>계정 관리</h2>
        <button className="nb-plain" onClick={async () => {
          await signOut();
          navigate('/login',{replace:true});
        }}>{user?.isGuest ? '게스트 모드 종료' : '로그아웃'}</button>
      </section>
    </main>
  </div>;
}
