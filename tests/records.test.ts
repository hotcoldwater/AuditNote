import { describe, expect, it } from 'vitest';
import { datedRows, monthGrid, recordStats, type Entry } from '../src/components/recordStats';
import { readPages } from '../src/components/recordAttempts';

function entry(date:string, status:string, source:Entry['source']='기준서', id='a'):Entry {
  return {id, key:date+status, date, status, source, part:1, chapter:2, title:'', context:'', score:status==='WRONG' ? 0 : 90};
}

describe('record notebook', () => {
  it('uses Korean midnight and the correct Monday offset, including leap years', () => {
    const days = datedRows([entry('2026-12-31T14:59Z','WRONG'),entry('2026-12-31T15:00Z','CORRECT')]);
    expect(days.map(r=>r.day)).toEqual(['2027-01-01','2026-12-31']);
    expect(monthGrid('2024-02').days[28]).toBe('2024-02-29');
    expect(monthGrid('2026-03').offset).toBe(6);
    expect(monthGrid('2026-06').offset).toBe(0);
  });

  it('excludes skips and broken dates but counts submitted zero scores', () => {
    const rows = datedRows([entry('bad','CORRECT'),entry('2026-12-01','SKIPPED'),entry('2026-12-01','WRONG'),
      entry('2026-12-01','EXCELLENT'),entry('2026-12-02','REVIEW')]);
    const stats = recordStats(rows,'2026-12');
    expect(stats.days.get('2026-12-01')).toBe(2);
    expect(stats.parts[0]).toMatchObject({count:3,correct:1,rate:33});
    expect(stats.parts[1].rate).toBeNull();
    expect(recordStats(rows,'2026-11').rate).toBeNull();
    expect(recordStats(rows.slice(0,1),'2026-12').rate).toBe(0);
  });

  it('deduplicates paper and practice retries independently of standards', () => {
    const rows = datedRows([entry('2026-11-01','WRONG'),entry('2026-11-02','WRONG','연도별 시험'),
      entry('2026-12-01','CORRECT','기출'),entry('2026-12-02','EXCELLENT','기출'),entry('2026-12-04','SKIPPED','기출')]);
    expect(recordStats(rows)).toMatchObject({count:4,rate:50,recovered:1});
    expect(recordStats(rows,'2026-12').recovered).toBe(1);
    expect(recordStats(rows,'2026-11').recovered).toBe(0);
    expect(recordStats(rows,'2026-11').queue).toMatchObject([{row:{source:'기준서'},misses:1}]);
  });

  it('preserves past monthly results but uses the latest answer for review', () => {
    const rows = datedRows([entry('2026-10-01','WRONG'),entry('2026-10-02','CORRECT'),entry('2026-12-01','WRONG'),
      entry('2026-12-02','REVIEW'),entry('2026-12-03','WRONG','기출'),{...entry('2026-12-04','WRONG','기출','gone'),part:null}]);
    expect(recordStats(rows,'2026-10').recovered).toBe(1);
    expect(recordStats(rows,'2026-12').queue).toMatchObject([{misses:2,row:{source:'기준서'}},{misses:1,row:{source:'기출'}}]);
    expect(recordStats(datedRows([...rows,entry('2026-10-03','WRONG')]),'2026-10').recovered).toBe(0);
  });

  it('reads all pages without duplicating boundary rows and propagates failures', async () => {
    const data = Array.from({length:1001},(_,i)=>i);
    expect(await readPages(async (from,to)=>data.slice(from,to+1))).toEqual(data);
    await expect(readPages(async () => {throw new Error('offline');})).rejects.toThrow('offline');
  });
});
