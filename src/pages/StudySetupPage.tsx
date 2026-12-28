import { useEffect, useState } from 'react';
import { PracticeSetup, type PracticeItem } from '../components/PracticeSetup';
import { getStudyPartTitle } from '../lib/partMeta';
import { getStandardLocationLines } from '../lib/standardDisplay';
import { loadUserStandardStatsMap } from '../lib/attempts';
import { useAuth } from '../lib/auth';
import { fetchActiveStandards, sortStandardsForStudySequence } from '../lib/standards';

export function StudySetupPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<PracticeItem[] | null>(null);
  const [notice, setNotice] = useState<string>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!user) return;
    let active = true;
    setItems(null);
    setNotice(undefined);
    Promise.all([fetchActiveStandards(), loadUserStandardStatsMap(user.id)]).then(([payload, stats]) => {
      if (!active) return;
      setNotice(payload.notice);
      setItems(sortStandardsForStudySequence(payload.standards).map(s => ({
        id: s.id, part: s.part_no ?? 0, partTitle: getStudyPartTitle(s.part_no ?? 0),
        chapter: s.chapter_no ?? 0, chapterTitle: getStandardLocationLines(s)[1] || '기타',
        title: s.title, level: s.level, years: s.exam_years ?? [], status: stats.get(s.id)?.last_result_status
      })));
    }).catch(() => {
      if (!active) return;
      setNotice('학습 범위를 불러올 수 없습니다.');
      setItems([]);
    });
    return () => { active = false; };
  }, [user?.id, retry]);
  return <PracticeSetup items={items} notice={notice} onRetry={() => setRetry(n => n+1)}/>;
}
