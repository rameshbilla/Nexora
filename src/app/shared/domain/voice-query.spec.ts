import { normalizeSpokenQuery, pickBestQuery } from './voice-query';

describe('normalizeSpokenQuery', () => {
  it('joins spelled-out letters', () => {
    expect(normalizeSpokenQuery('latest o t p')).toBe('Latest OTP');
    expect(normalizeSpokenQuery('which e m i is due next')).toBe('Which EMI is due next');
  });

  it('turns spoken rupees into an amount', () => {
    expect(normalizeSpokenQuery('payments above 500 rupees')).toBe('Payments above ₹500');
    expect(normalizeSpokenQuery('rupees 1,200 to swiggy')).toBe('₹1,200 to swiggy');
  });

  it('drops filler words', () => {
    expect(normalizeSpokenQuery('hey nexora show me my pending bills please')).toBe('My pending bills');
    expect(normalizeSpokenQuery('please')).toBe('Please');
  });
});

describe('pickBestQuery', () => {
  it('prefers the first alternative the assistant understands', () => {
    const understood = (q: string) => /swiggy/i.test(q);
    expect(pickBestQuery(['how much on swiggly', 'how much on swiggy'], understood)).toBe('How much on swiggy');
  });

  it('falls back to the most likely alternative', () => {
    expect(pickBestQuery(['first guess', 'second guess'], () => false)).toBe('First guess');
    expect(pickBestQuery([], () => true)).toBe('');
  });
});
