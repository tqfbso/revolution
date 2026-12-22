import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { line, SPOKEN } from '../src/command/radio';
import { PLACES } from '../src/sim/company/brodna';

describe('the company net', () => {
  it('has a recording for every line it means to speak', () => {
    for (const key of Object.keys(SPOKEN)) {
      const file = `public/audio/command/${key.replaceAll(':', '_')}.mp3`;
      expect(existsSync(file), file).toBe(true);
    }
  });
  it('has words for everything the battle reports', () => {
    const keys = 'contact there set pinned broken cleared lost hit rocket low spent supplied fresh';
    for (const who of ['A', 'C', 'F', 'R', 'S'] as const)
      for (const key of keys.split(' ')) expect(line(who, key), `${who} ${key}`).not.toBe('');
    for (const p of PLACES)
      for (const what of ['took', 'gone'])
        expect(line('H', `${what}:${p.key}`)).toMatch(/^Brigade/);
  });
});
