import { buildDevSeed } from './dev-seed';
import { answerLocally } from './local-assistant';

describe('local assistant (dev stand-in for financial-assistant)', () => {
  const db = buildDevSeed(new Date());

  it('lists pending bills with a total that equals the sum of items', () => {
    const r = answerLocally('What are my pending bills this month?', db);
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.total).toBe(r.items.reduce((s, i) => s + (i.amount ?? 0), 0));
  });

  it('answers EMI questions', () => {
    const r = answerLocally('Which EMI is due next?', db);
    expect(r.answer).toContain('next EMI');
  });

  it('falls back to suggestions for unknown questions', () => {
    const r = answerLocally('Tell me a joke', db);
    expect(r.items).toEqual([]);
    expect(r.suggestions.length).toBeGreaterThan(0);
  });
});
