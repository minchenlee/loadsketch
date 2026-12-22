// The search of "Find anything" (src/app/quickFind.ts).
import { expect, it } from 'vitest';
import { find, type Findable } from '../src/app/quickFind.ts';

const items: Findable[] = [
  { id: 'run', group: 'Actions', label: '執行', also: 'run start' },
  { id: 'cache', group: 'Components', label: '快取', also: 'Cache cache', about: '記憶體快取，像 Redis' },
  { id: 'db', group: 'Components', label: '資料庫', also: 'Database database', about: '查不到快取時才讀' },
  { id: 'stampede', group: 'Examples', label: '快取踩踏', also: 'Cache stampede cache-stampede' },
  { id: 'storm', group: 'Examples', label: '重試風暴', also: 'Retry storm retry-storm' },
];
const ids = (q: string, max = 9) => find(items, q, max).flatMap((g) => g.items.map((i) => i.id));

it('finds by the shown name, the English name and the description, names first', () => {
  expect(ids('快取')).toEqual(['cache', 'db', 'stampede']);
  expect(ids('storm')).toEqual(['storm']);
  expect(ids('redis')).toEqual(['cache']);
});
it('the group with the best match comes first', () => {
  expect(find(items, '快取踩踏', 9)[0].group).toBe('Examples');
});
it('needs every word, in any order', () => {
  expect(ids('storm retry')).toEqual(['storm']);
  expect(ids('storm cache')).toEqual([]);
});
it('an empty query lists everything, at most `max` of a group', () => {
  expect(ids('  ')).toHaveLength(items.length);
  expect(ids('', 1)).toEqual(['run', 'cache', 'stampede']);
});
