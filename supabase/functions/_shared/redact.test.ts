import { assert, assertEquals, assertFalse } from '@std/assert';
import { extractOtp, isOtpMessage, redactForAi } from './redact.ts';

Deno.test('removes OTPs, PINs and CVVs', () => {
  const out = redactForAi('Your OTP is 482913. UPI PIN 1234. CVV 321.');
  assertFalse(/482913|1234|321/.test(out), out);
});

Deno.test('masks card and account numbers to last 4', () => {
  const out = redactForAi('Card 4111 1111 1111 1234 and A/c XXXXXX4521 debited');
  assert(out.includes('XXXX1234'), out);
  assert(out.includes('XXXX4521'), out);
  assertFalse(out.includes('4111'), out);
});

Deno.test('removes PAN, Aadhaar, email, phone and links', () => {
  const out = redactForAi('PAN ABCDE1234F Aadhaar 1234 5678 9012 mail a.b@example.com call 9876543210 https://x.example/y');
  assertFalse(/ABCDE1234F|5678 9012|example\.com|9876543210|https/.test(out), out);
});

Deno.test('keeps amounts, dates and merchants', () => {
  const out = redactForAi('Rs.1,850.00 debited on 22-04-26 to BSES Rajdhani');
  assert(out.includes('Rs.1,850.00') && out.includes('22-04-26') && out.includes('BSES Rajdhani'), out);
});

Deno.test('truncates long input', () => {
  assertEquals(redactForAi('a'.repeat(5000), 100).length, 102);
});

Deno.test('detects OTP messages locally', () => {
  assert(isOtpMessage('482913 is your one time password'));
  assertEquals(extractOtp('Use OTP 660152 to verify'), '660152');
  assertFalse(isOtpMessage('Rs 500 debited'));
});
