import { expect, it } from 'vitest';
import { diary } from '../src/front/diary';

it('tells a slow graphics card from a slow script, half minute by half minute', () => {
  const d = diary();
  for (let i = 0; i < 1800; i++) d.frame(16.7, 3, 9, 1, 40);
  for (let i = 0; i < 1000; i++) d.frame(i % 100 ? 30 : 60, 4, 28, 0.8, 200);
  d.frame(90000, 0, null, 1, 200);
  const [head, , first, second, ...rest] = d.text('a Mac').split('\n');
  expect(head).toBe('a Mac');
  expect(first.trim().split(/\s+/)).toEqual([
    '0:30',
    '60',
    '0',
    '17',
    '9.0',
    '3.0',
    '3',
    '100%',
    '40',
  ]);
  const s = second.trim().split(/\s+/);
  expect([s[1], s[2], s[3], s[7], s[8]]).toEqual(['33', '10', '60', '80%', '200']);
  expect(Number(s[4])).toBeCloseTo(28, 0);
  expect(rest).toEqual([]);
});
