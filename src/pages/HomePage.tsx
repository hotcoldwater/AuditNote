import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listUserStandardStats } from '../lib/attempts';
import { useAuth } from '../lib/auth';
import { getOrderedStudyParts, getStudyPartTitle } from '../lib/partMeta';
import { fetchActiveStandards } from '../lib/standards';
import type { Standard, UserStandardStats } from '../types';
import { NotebookIndex } from '../components/Notebook';

export function buildProgressItems(standards: Standard[], stats: UserStandardStats[]) {
  const attempted = new Map(stats.filter(s => s.attempt_count > 0).map(s => [s.standard_id, s.last_result_status]));
  return getOrderedStudyParts().map(part => {
    const rows = standards.filter(s => s.is_active && s.part_no === part);
    const done = rows.filter(s => attempted.has(s.id));
    const correct = done.filter(s => ['CORRECT', 'EXCELLENT'].includes(attempted.get(s.id) ?? '')).length;
    return { part, title: getStudyPartTitle(part), correct, done: done.length, total: rows.length };
  });
}

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<string>();
  const [items, setItems] = useState<ReturnType<typeof buildProgressItems> | null>(null);
  const [retry, setRetry] = useState(0);
  const userId = user?.id;
  useEffect(() => {
    let active = true;
    if (!userId) return;
    setItems(null);
    setNotice(undefined);
    Promise.all([fetchActiveStandards(), listUserStandardStats(userId)])
      .then(([payload, stats]) => {
        if (!active) return;
        setNotice(payload.notice);
        setItems(buildProgressItems(payload.standards, stats));
      })
      .catch(() => {
        if (!active) return;
        setNotice('진도를 불러올 수 없습니다.');
        setItems([]);
      });
    return () => { active = false; };
  }, [userId, retry]);

  return <NotebookIndex items={items} notice={notice} onRetry={() => setRetry(n => n+1)}
    onStart={() => navigate('/study/setup')}/>;
}
