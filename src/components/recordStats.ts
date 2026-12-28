import { getOrderedStudyParts } from '../lib/partMeta';

export const sources = ['전체', '기준서', '기출', '연도별 시험'] as const;
export type Source = typeof sources[number];

export interface Entry {
  key: string;
  id: string;
  source: Exclude<Source,'전체'>;
  context: string;
  title: string;
  part?: number | null;
  chapter?: number | null;
  status: string;
  score?: number | null;
  date: string;
  method?: string | null;
  count?: number;
  answer?: string;
  feedback?: string | null;
}
export type RecordRow = Entry & { day: string };

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' });
export const dayKey = (date: number | Date) => calendar.format(date);
export const two = (n: number) => String(n).padStart(2,'0');
export const isRight = (row: Entry) => row.status === 'CORRECT' || row.status === 'EXCELLENT';

export function datedRows(entries: Entry[]) {
  return entries.flatMap(entry => {
    const time = Date.parse(entry.date);
    return entry.status === 'SKIPPED' || !Number.isFinite(time) ? [] : [{ ...entry, day:dayKey(time) }];
  }).sort((a,b) => Date.parse(b.date) - Date.parse(a.date));
}

export function monthGrid(month: string) {
  const [year, number] = month.split('-').map(Number);
  const offset = (new Date(Date.UTC(year,number-1,1)).getUTCDay()+6)%7;
  const length = new Date(Date.UTC(year,number,0)).getUTCDate();
  return { offset, days:Array.from({length}, (_,i) => month+'-'+two(i+1)) };
}

function totals(rows: RecordRow[]) {
  const correct = rows.filter(isRight).length;
  return { count:rows.length, correct, rate:rows.length ? Math.round(correct*100/rows.length) : null };
}

// Input is newest first. A paper and an individual exam exercise can refer to the same question.
export function recordStats(all: RecordRow[], period = '') {
  const rows = all.filter(r => r.day.startsWith(period));
  const days = new Map<string,number>();
  for (const row of rows) days.set(row.day,(days.get(row.day) ?? 0)+1);
  const parts = getOrderedStudyParts().map(part => ({ part, ...totals(rows.filter(r => r.part === part)) }));
  const pending = new Map<string,{ row:RecordRow; misses:number }>();
  const corrected = new Set<string>();
  for (const row of [...all].reverse()) {
    const key = (row.source === '기준서' ? 's:' : 'e:')+row.id;
    if (isRight(row)) {
      if (pending.delete(key) && row.day.startsWith(period)) corrected.add(key);
    } else {
      if (row.day.startsWith(period)) corrected.delete(key);
      pending.set(key, {row, misses:(pending.get(key)?.misses ?? 0)+1});
    }
  }
  // Review always reflects the latest result, even while viewing a past month.
  const queue = [...pending.values()].filter(item => item.row.part && item.row.chapter)
    .sort((a,b) => b.misses-a.misses || Date.parse(b.row.date)-Date.parse(a.row.date));
  return { rows, days, parts, ...totals(rows), recovered:corrected.size, queue };
}
