/** One login parsed from pasted text, before it is saved to the password vault. */
export interface ParsedLogin {
  title: string;
  username: string;
  password: string;
}

const HEADER = /^(version|title|site|account|name)\b.*\b(login|user|id)\b.*\bpass/i;

/**
 * Parses a pasted list of logins, one per line, as copied from a spreadsheet or notes:
 *
 *   Title <TAB> [account label] <TAB> Login ID <TAB> Password
 *
 * Tab-separated lines keep empty columns and are read as title / label / login / password, except
 * a 3-column row with a filled 2nd column, which is title / login / password. Other lines are split on 2+ spaces,
 * "|" or ",". A line holding a single value right after a row that has no password is taken as
 * that row's password (spreadsheet cells with line breaks paste that way). Header rows are skipped.
 */
export function parseLogins(text: string): ParsedLogin[] {
  const out: ParsedLogin[] = [];
  let prev: ParsedLogin | null = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (!raw.trim() || HEADER.test(raw.trim())) {
      prev = null;
      continue;
    }
    const cols = raw.includes('\t')
      ? raw.split('\t').map((c) => c.trim())
      : raw.trim().split(/\s*\|\s*|\s*,\s*|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    const filled = cols.filter(Boolean);

    // Continuation: lone value under a row that had no password.
    if (filled.length === 1 && prev && !prev.password) {
      prev.password = filled[0];
      prev = null;
      continue;
    }

    let title = '';
    let label = '';
    let username = '';
    let password = '';
    const tabbed = raw.includes('\t');
    if (tabbed && !(cols.length === 3 && cols[1])) [title, label, username, password] = cols;
    else if (cols.length >= 3) [title, username, password] = cols;
    else if (cols.length === 2) [title, username] = cols;
    else [title] = cols;
    label ??= '';
    username ??= '';
    password ??= '';
    // Extra columns (notes, stray tabs) are folded into the password only if it was empty.
    if (!password && cols.length > 4) password = cols.slice(4).find(Boolean) ?? '';

    title = [title, label].filter(Boolean).join(' · ').replace(/\s+/g, ' ');
    // Normalise "name@gmail. com" style typos in e-mail logins.
    username = username.replace(/@(\S+)\.\s+(\w+)$/, '@$1.$2');
    if (!title && !username && !password) continue;
    const row: ParsedLogin = { title: title || username || 'Untitled', username, password };
    out.push(row);
    prev = row;
  }
  return out;
}
