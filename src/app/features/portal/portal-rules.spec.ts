// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('reminder job rules', () => {
  it('the bundled copy matches the app’s own rules (run: node scripts/build-portal-rules.mjs)', () => {
    const src = (f: string) => readFileSync(`src/app/shared/domain/${f}.ts`, 'utf8');
    const out = readFileSync('supabase/functions/_shared/portal-rules.js', 'utf8');
    const want = out.match(/portal-rules-source: ([0-9a-f]+)/)?.[1];
    let h = 5381;
    for (const c of ['portal', 'rentals', 'lending', 'day-math', 'chit-group'].map(src).join('').replace(/\r/g, '')) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
    expect(want).toBe(h.toString(16));
  });
});
