import { assert, assertEquals, assertFalse } from '@std/assert';
import { dueText, mentionsUnknownNumbers, periodRange } from './answer.ts';

const result = {
  items: [
    { label: 'BSES', amount: 185000, detail: 'Due in 3 days' },
    { label: 'Airtel', amount: 79900, detail: 'Due in 7 days' },
  ],
  total: 264900,
  totalLabel: 'Total',
};

Deno.test('accepts prose that only uses computed numbers', () => {
  assertFalse(mentionsUnknownNumbers('You have 2 bills due, totalling ₹2,649.', result));
  assertFalse(mentionsUnknownNumbers('Here are your pending bills.', result));
});

Deno.test('rejects invented figures (prompt-injection or hallucination)', () => {
  assert(mentionsUnknownNumbers('You owe ₹9,999 in total.', result));
  assert(mentionsUnknownNumbers('You have 5 bills due.', result));
});

Deno.test('period ranges', () => {
  const r = periodRange('last_month', new Date('2026-04-15T06:00:00Z'));
  assertEquals(r, { from: '2026-03-01', to: '2026-03-31', label: 'last month' });
});

Deno.test('due text', () => {
  assertEquals(dueText(0), 'Due today');
  assertEquals(dueText(1), 'Due in 1 day');
  assertEquals(dueText(-2), 'Overdue by 2 days');
});
