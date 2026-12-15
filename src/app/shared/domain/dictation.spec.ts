import { dictationCommand, parseDictation } from './dictation';

describe('dictation', () => {
  it('capitalises a sentence start and spaces after existing text', () => {
    expect(parseDictation('buy milk', '')).toEqual([{ kind: 'text', text: 'Buy milk' }]);
    expect(parseDictation('and eggs', 'Buy milk')).toEqual([{ kind: 'text', text: ' and eggs' }]);
    expect(parseDictation('and eggs', 'Buy milk ')).toEqual([{ kind: 'text', text: 'and eggs' }]);
    expect(parseDictation('call mom', 'Done.')).toEqual([{ kind: 'text', text: ' Call mom' }]);
  });

  it('turns spoken punctuation into marks', () => {
    expect(parseDictation('hello comma how are you question mark', '')).toEqual([{ kind: 'text', text: 'Hello, how are you?' }]);
    expect(parseDictation('done full stop next one', '')).toEqual([{ kind: 'text', text: 'Done. Next one' }]);
    expect(parseDictation('full stop', 'The end')).toEqual([{ kind: 'text', text: '.' }]);
  });

  it('keeps a punctuation word at the very start of a line as a word', () => {
    expect(parseDictation('comma', '')).toEqual([{ kind: 'text', text: 'Comma' }]);
  });

  it('starts new lines', () => {
    expect(parseDictation('milk new line eggs', '')).toEqual([
      { kind: 'text', text: 'Milk' },
      { kind: 'newline' },
      { kind: 'text', text: 'Eggs' },
    ]);
    expect(parseDictation('New paragraph', 'x')).toEqual([{ kind: 'newline' }]);
  });

  it('recognises whole-utterance commands only', () => {
    expect(dictationCommand('Bullet list')).toBe('bullets');
    expect(dictationCommand('check list.')).toBe('checklist');
    expect(dictationCommand('to-do list')).toBe('checklist');
    expect(dictationCommand('Stop listening')).toBe('stop');
    expect(dictationCommand('undo')).toBe('undo');
    expect(dictationCommand('make a bullet list of chores')).toBeNull();
  });
});
