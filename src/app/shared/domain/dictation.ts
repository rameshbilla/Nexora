/**
 * Voice dictation for notes: turns what the speech recognizer heard into text to insert.
 *
 * - Spoken punctuation becomes the mark: "full stop", "comma", "question mark",
 *   "exclamation mark", "colon", "semicolon".
 * - "new line" / "next line" / "new paragraph" start a new line (a new item inside a list).
 * - Words are spaced against the text already before the caret, and a sentence's first word
 *   is capitalised.
 * - A whole utterance that is just a command ("bullet list", "checklist", "undo", "stop
 *   listening"…) runs that command instead of being typed.
 */
export type DictationOp = { kind: 'text'; text: string } | { kind: 'newline' };

export type DictationCommand = 'bullets' | 'numbers' | 'checklist' | 'heading' | 'undo' | 'stop';

/** The commands a user can say, for help text. */
export const DICTATION_HELP = [
  '"full stop", "comma", "question mark"',
  '"new line"',
  '"bullet list", "numbered list", "checklist", "heading"',
  '"undo", "stop listening"',
];

const PUNCT: [string, string][] = [
  ['full stop', '.'],
  ['question mark', '?'],
  ['exclamation mark', '!'],
  ['exclamation point', '!'],
  ['semicolon', ';'],
  ['semi colon', ';'],
  ['comma', ','],
  ['colon', ':'],
];
const NEWLINE = ['new line', 'next line', 'new paragraph', 'next paragraph'];

const COMMANDS: Record<string, DictationCommand> = {
  'bullet list': 'bullets',
  bullets: 'bullets',
  'bullet points': 'bullets',
  'numbered list': 'numbers',
  'number list': 'numbers',
  checklist: 'checklist',
  'check list': 'checklist',
  'to do list': 'checklist',
  'todo list': 'checklist',
  heading: 'heading',
  title: 'heading',
  undo: 'undo',
  'undo that': 'undo',
  'stop listening': 'stop',
  'stop dictation': 'stop',
  'stop dictating': 'stop',
};

const simplify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.,!?;:]+/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The command a whole utterance asks for, or null when it is text to type. */
export function dictationCommand(spoken: string): DictationCommand | null {
  return COMMANDS[simplify(spoken)] ?? null;
}

const capitalise = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * Turns one utterance into insert operations. `before` is the text on the caret's line before
 * the caret: it decides the leading space and whether the first word starts a sentence.
 */
export function parseDictation(spoken: string, before: string): DictationOp[] {
  const words = spoken.trim().split(/\s+/).filter(Boolean);
  const ops: DictationOp[] = [];
  let buf = '';
  let ctx = before;
  const flush = () => {
    if (buf) ops.push({ kind: 'text', text: buf });
    buf = '';
  };
  const phraseAt = (i: number, phrase: string) => {
    const parts = phrase.split(' ');
    if (i + parts.length > words.length) return 0;
    for (let k = 0; k < parts.length; k++) if (simplify(words[i + k]) !== parts[k]) return 0;
    return parts.length;
  };

  for (let i = 0; i < words.length; ) {
    const nl = NEWLINE.map((p) => phraseAt(i, p)).find((n) => n > 0);
    if (nl) {
      flush();
      ops.push({ kind: 'newline' });
      ctx = '';
      i += nl;
      continue;
    }
    const p = PUNCT.map(([phrase, mark]) => ({ n: phraseAt(i, phrase), mark })).find((x) => x.n > 0);
    // Punctuation needs a word before it on the line ("comma" alone at the start is a word).
    if (p && ctx.trim()) {
      buf += p.mark;
      ctx += p.mark;
      i += p.n;
      continue;
    }
    const startsSentence = !ctx.trim() || /[.!?]\s*$/.test(ctx);
    const space = ctx && !/\s$/.test(ctx) ? ' ' : '';
    const word = startsSentence ? capitalise(words[i]) : words[i];
    buf += space + word;
    ctx += space + word;
    i++;
  }
  flush();
  return ops;
}
