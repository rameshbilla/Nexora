/**
 * First-visit guided tours. Each screen has a short tour shown the first time the user opens
 * it; every step highlights one element (CSS selector, found on the visible page) or, without
 * a target, shows a centred card. Steps whose element is not on screen (e.g. an empty list)
 * are skipped. Edit the texts here; the overlay lives in shared/ui/tour.component.ts.
 */
export interface TourStep {
  /** CSS selector of the element to highlight; omitted = centred card. */
  target?: string;
  title: string;
  text: string;
}

export interface Tour {
  key: string;
  /** Screen the tour belongs to (URL path without query string). */
  match: (path: string) => boolean;
  steps: TourStep[];
}

export const TOURS: Tour[] = [
  {
    key: 'home',
    match: (p) => p === '/tabs/home',
    steps: [
      { title: 'Welcome to Nexora 👋', text: 'A 30-second tour of the main screen. Tap Next to continue, or Skip anytime.' },
      { target: 'section.nx-hero.balance', title: 'Total balance', text: 'Money in your bank accounts after all expenses. Credit cards are not included. Tap "Total Balance" to see each account.' },
      { target: 'main .nx-grid-2', title: "This month's income & expenses", text: 'Updated automatically from your bank SMS and e-mails. Tap to open Finance.' },
      { target: '[aria-label="Ask the AI assistant"]', title: 'Ask anything', text: 'Ask "How much did I spend on Swiggy this year?" or "Gmail password". Answers come from your own data.' },
      { target: 'ion-tab-bar', title: 'Main sections', text: 'Home, Messages, Finance, Calendar and Profile. Each shows its own short tour the first time.' },
    ],
  },
  {
    key: 'messages',
    match: (p) => p === '/tabs/messages',
    steps: [
      { target: '[aria-label="Message source"]', title: 'Money messages only', text: 'Bank alerts, bills, reminders and OTPs. Promotions and personal chats are left out. Switch between All, Email and SMS here.' },
      { target: '[aria-label="Refresh messages"]', title: 'Refresh', text: 'Reads new SMS from your phone and updates the list.' },
      { target: '[aria-label="Search messages"]', title: 'Search', text: 'Search by name, bank or amount, for example "Susmitha" or "₹1,250".' },
      { target: '[aria-label="Recycle bin"]', title: 'Recycle bin', text: 'Deleted messages wait here so you can restore them.' },
      { target: 'main .nx-list', title: 'Categories', text: 'Messages are sorted for you. Open one and swipe left or right to move between messages.' },
    ],
  },
  {
    key: 'finance',
    match: (p) => p === '/tabs/finance',
    steps: [
      { target: 'main .nx-hero', title: 'Month summary', text: 'Income, expenses and savings for the month. Use the arrows to see earlier months.' },
      { target: '[aria-label="Finance sections"]', title: 'Shortcuts', text: 'Cards, budgets, monthly report, net worth and more.' },
      { target: '[aria-label="Transaction type"]', title: 'Filter', text: 'Show only income, expenses, transfers, or items to review.' },
      { target: '[aria-label="Search transactions"]', title: 'Search', text: 'Find a payee, bank, reference or an exact amount like "500".' },
      { target: 'main .nx-list', title: 'Your transactions', text: 'Tap one to set its category (Family, Groceries…). Nexora then remembers it for that person or shop.' },
    ],
  },
  {
    key: 'calendar',
    match: (p) => p === '/tabs/calendar',
    steps: [
      { target: '[aria-label="Month calendar"]', title: 'Due dates', text: 'Dots show bills, EMIs, premiums and renewals: red overdue, yellow due today, purple upcoming, green paid.' },
      { target: '[aria-label="Which reminders"]', title: 'Today or All', text: 'See the selected day, or every reminder at once.' },
      { target: 'main .nx-list', title: 'Update any item', text: 'Tap ⋮ on an item to Mark paid, Mark unpaid, stop a non-recurring item, or hide it.' },
      { target: '[aria-label="Add reminder"]', title: 'Your own reminders', text: 'Add personal reminders like "Vehicle PUC renewal".' },
    ],
  },
  {
    key: 'profile',
    match: (p) => p === '/tabs/profile',
    steps: [
      { target: 'main nav', title: 'Settings & tools', text: 'Passwords, categories, accounts, notifications, privacy, data export and app settings (text size, theme).' },
      { title: 'Tips', text: 'You can replay these tours anytime from App Settings → "Show tips again".' },
    ],
  },
  {
    key: 'assistant',
    match: (p) => p === '/assistant',
    steps: [
      { target: '.starters', title: 'Try a question', text: 'Tap a ready question, or type your own: any payee, category or period.' },
      { target: '.composer', title: 'Ask here', text: 'Password questions are answered on this phone only and need your fingerprint to show.' },
    ],
  },
  {
    key: 'passwords',
    match: (p) => p === '/settings/passwords',
    steps: [
      { title: 'Password vault 🔒', text: 'Logins are encrypted on this phone, never uploaded, and need your fingerprint to view.' },
      { target: '[aria-label="Add password"]', title: 'Add', text: 'Save one login at a time.' },
      { target: '[aria-label="Import passwords"]', title: 'Import a list', text: 'Paste many logins at once, copied from a sheet or notes.' },
      { target: '[aria-label="Backup and restore"]', title: 'Backup', text: 'Save an encrypted backup file so a lost phone or reinstall never loses them.' },
    ],
  },
];

export function tourFor(path: string): Tour | null {
  const p = path.split('?')[0].split('#')[0];
  return TOURS.find((t) => t.match(p)) ?? null;
}
