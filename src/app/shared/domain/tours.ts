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
  /** Other tours this one already explains: finishing it marks them seen too. */
  covers?: string[];
  /** Wait for a visit where at least one targeted step is on screen (not just the intro). */
  needsTarget?: boolean;
}

/** Smart Links item screen: /links/<id>, not the fixed sub-pages. */
const LINK_PAGES = new Set(['new', 'categories', 'quick-access']);
const isLinkDetail = (p: string) => {
  const m = /^\/links\/([^/]+)$/.exec(p);
  return !!m && !LINK_PAGES.has(m[1]);
};

/** Where Messages and AI chat are since 0.4.2. */
const BAR_STEPS: TourStep[] = [
  { target: 'nx-home a.msg', title: 'Messages 💬', text: 'Your SMS and e-mails, sorted for you, are here now. The red number shows unread messages.' },
  { target: '[aria-label="Ask the AI assistant"]', title: 'AI Chat', text: 'Tap the round button in the middle to ask "How much did I spend on Swiggy this year?" or "Gmail password". Answers come from your own data.' },
];

/** Steps for what is new on Home in 0.3.7 (Quick add, Today, banks row, Smart Links, Quick Access). */
const HOME_NEW_STEPS: TourStep[] = [
  { target: 'nx-home [aria-label="Quick add"]', title: 'Quick add ➕', text: 'Add an expense, income, task, note, event, reminder, document, Smart Link or loan payment from one place.' },
  { target: '[aria-label="Today\'s tasks"]', title: 'Today', text: 'Tasks due today and overdue. Tap the circle to tick one off.' },
  { target: '[aria-label="Your banks"]', title: 'Your banks', text: 'Each bank with its balance. Tap a bank to see its accounts, cards and transactions.' },
  { target: 'a.qk[aria-label^="Smart Links"]', title: 'Smart Links', text: 'Keep Drive files, important emails, SMS, WhatsApp messages and websites in one place.' },
  { target: '[aria-label="My Quick Access"]', title: 'My Quick Access', text: 'Saved items you open most. One tap opens them.' },
];

export const TOURS: Tour[] = [
  {
    key: 'home',
    match: (p) => p === '/tabs/home',
    steps: [
      { title: 'Welcome to Nexora 👋', text: 'A 30-second tour of the main screen. Tap Next to continue, or Skip anytime.' },
      { target: 'section.nx-hero.balance', title: 'Available balance', text: 'Money in your bank accounts minus credit card bills. Tap "Available Balance" to see each account and card. Tap a short amount such as ₹1.62L to see it in full.' },
      { target: 'main .nx-grid-2', title: "This month's income & expenses", text: 'Updated automatically from your bank SMS and e-mails. Tap to open Finance.' },
      ...HOME_NEW_STEPS,
      ...BAR_STEPS,
      { target: 'ion-tab-bar', title: 'Main sections', text: 'Home, Finance, AI Chat, Calendar and Profile. Each shows its own short tour the first time.' },
    ],
    covers: ['home-new-0.3.7', 'home-new-0.4.2'],
  },
  {
    // The bottom bar changed in 0.4.2: Messages moved to the top of Home, AI chat to the middle.
    key: 'home-new-0.4.2',
    match: (p) => p === '/tabs/home',
    needsTarget: true,
    steps: [{ title: 'New places ✨', text: 'Messages and AI chat have moved. A quick look:' }, ...BAR_STEPS],
  },
  {
    // People who already took the Home tour see only what is new.
    key: 'home-new-0.3.7',
    match: (p) => p === '/tabs/home',
    needsTarget: true,
    steps: [{ title: "What's new ✨", text: 'Quick add, Tasks, banks on Home, Smart Links and My Quick Access. A quick look:' }, ...HOME_NEW_STEPS],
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
    key: 'tasks',
    match: (p) => p === '/tasks',
    steps: [
      { title: 'Tasks ✅', text: 'Your to-dos for today and later, with priorities, repeats and reminders.' },
      { target: '[aria-label="Add a task for today"]', title: 'Add in one line', text: 'Type and press Add: it is due today. Use + for a date, time, repeat or reminder.' },
      { target: 'nx-task-row .tick', title: 'Tick it off', text: 'Tap the circle when it is done. A repeating task moves to its next date; Undo is on the message.' },
      { target: '[aria-label="Task lists"]', title: 'Lists', text: 'Today (with overdue), Upcoming, No date, All open, and Completed: the history of everything you finished.' },
      { target: '[aria-label="Task filters"]', title: 'Search & filter', text: 'Find tasks by word, category or priority.' },
      { target: '[aria-label="New task"]', title: 'New task', text: 'Add a task with date, time, priority, category, repeat and reminder.' },
    ],
  },
  {
    key: 'task-form',
    match: (p) => p === '/tasks/new',
    steps: [
      { target: '[aria-label="Due date"]', title: 'When', text: 'Today, tomorrow, any date, or no date. Add a time if it matters.' },
      { target: '[aria-label="Priority"]', title: 'Priority', text: 'High-priority tasks show a red flag and come first.' },
      { target: '#tf-rep', title: 'Repeat', text: 'Daily, weekly (pick the days), monthly or yearly, every 1 or more. Past times you did it stay in the history.' },
      { title: 'Reminder 🔔', text: 'The phone reminds you at the time (or 9:00 AM), or earlier if you choose. Morning and evening summaries are in Settings → Notifications.' },
    ],
  },
  {
    key: 'reports',
    match: (p) => p === '/reports',
    steps: [
      { title: 'Reports 📊', text: 'Every summary and report in one place: today, this week, monthly, budgets, upcoming payments, lending, chits, interest and tasks.' },
      { target: '[aria-label="Money reports"]', title: 'Money', text: 'Budgets month by month, payments due in the next 7, 30 or 90 days, and your lending, chit and interest records. Most can be downloaded as CSV for Excel.' },
      { target: '[aria-label="Tasks reports"]', title: 'Tasks', text: 'How many tasks you finished, on time or late, by day and category.' },
      { title: 'Weekly summary', text: 'Turn on a Sunday summary of your week in Settings → Notifications.' },
    ],
  },
  {
    key: 'analytics',
    match: (p) => p === '/analytics',
    steps: [
      { title: 'Analytics 📊', text: 'Where your money goes, month by month. Use the arrows at the top to change the month.' },
      { target: '[aria-label="Analytics views"]', title: 'Views', text: 'Overview, every expense category, income sources and your budgets.' },
      { target: '[aria-label="Monthly comparison"]', title: 'Monthly comparison', text: 'Tap a bar to see that month. Switch between expense and income.' },
    ],
  },
  {
    key: 'goals',
    match: (p) => p === '/goals',
    steps: [
      { title: 'My Goals 🎯', text: 'Save for a car, a house, a trip or an emergency fund. Small steps, big dreams.' },
      { target: '[aria-label="Goals"]', title: 'Your goals', text: 'Tap a goal to add or take out money, and to see how much to save each month.' },
    ],
  },
  {
    key: 'calculator',
    match: (p) => p === '/calculator',
    steps: [
      { title: 'Calculator 🧮', text: 'A quick calculator, plus EMI, SIP, FD / RD and GST calculators. Everything stays on your phone.' },
      { target: '[aria-label="Calculators"]', title: 'Pick a calculator', text: 'Basic keeps a history of your sums. EMI shows the interest and a year-by-year schedule. Drag the sliders to try different numbers.' },
    ],
  },
  {
    key: 'rentals',
    match: (p) => p === '/rentals',
    steps: [
      { title: 'Rental Manager 🏠', text: 'Properties, units, tenants and rent in one place. Free, like the rest of Nexora.' },
      { title: 'How it works', text: 'Add a property and its units, then start an agreement with the tenants. Rent for each period is created 10 days before it is due, once only.' },
      { title: 'Payments', text: 'Record cash straight away. For UPI or bank transfers, save the reference ID and mark it verified after you see it in your own bank app. Part payments and advances are handled for you.' },
    ],
  },
  {
    key: 'medicines',
    match: (p) => p === '/medicines',
    steps: [
      { title: 'Medicine Manager 💊', text: 'Keep medicine details, your cabinet and expiry dates in one place. It stores and finds information; it never tells you what to take.' },
      { target: '[aria-label="Quick actions"]', title: 'Quick actions', text: 'Add a medicine, read a label with the camera, or ask in English or Telugu. Photos and questions about medicines are read on your phone.' },
      { title: 'Check the source', text: 'What you type is marked "Unverified" until you check it against the label or an official source. Ask a doctor or pharmacist before taking any medicine.' },
    ],
  },
  {
    key: 'card-emis',
    match: (p) => /^\/finance\/cards\/[^/]+$/.test(p) && p !== '/finance/cards/new',
    needsTarget: true,
    steps: [
      { target: '[aria-label="Card EMIs"]', title: 'Card EMIs', text: 'Bought something on EMI? Add it here, or open the purchase and tap "Convert to EMI". Only the monthly EMI then counts in the payable.' },
      { title: 'Refunds', text: 'Refunds on a credit card do not reduce the payable: only bill payments do, until the bank adjusts the refund in a statement.' },
    ],
  },
  {
    key: 'smart-links',
    match: (p) => p === '/links',
    steps: [
      { title: 'Smart Links 🔖', text: 'Save Google Drive files, important emails, SMS and WhatsApp messages, websites and documents, and open them in one tap. Only the link or text you save is kept; nothing is copied.' },
      { target: '[aria-label="Quick add"]', title: 'Quick add', text: 'Tap + and choose what to save: Drive, Gmail, SMS, WhatsApp, website or another document.' },
      { target: '[aria-label="Search saved items"]', title: 'Search', text: 'Find anything by title, tag, sender, contact or website. Type #tag to see one tag.' },
      { target: '[aria-label="Filters"]', title: 'Filters & sort', text: 'Narrow by category, source, date added, favorites, important or pinned, and change the order.' },
      { target: '[aria-label="Sections"]', title: 'Sections', text: 'Drive, Emails, SMS, WhatsApp, Websites and Documents, plus Favorites, Important, Pinned, Recently opened and Expiring.' },
      { target: 'nx-link-card [aria-label^="More actions"]', title: 'Item actions', text: 'Tap ⋮ to favorite, mark important, pin, put on Home, share, copy, edit or delete.' },
      { target: '[aria-label="My Quick Access on Home"]', title: 'My Quick Access', text: 'Choose which items show on Home and in what order.' },
      { target: '[aria-label="Categories"]', title: 'Categories', text: 'Add, rename or remove categories. Removing one never deletes your items.' },
    ],
  },
  {
    key: 'link-form',
    match: (p) => p === '/links/new',
    steps: [
      { target: '[aria-label="What are you saving?"]', title: 'What are you saving?', text: 'The form changes to fit: a link for Drive and websites, the text for SMS and WhatsApp.' },
      { target: 'button.pick', title: 'Pick, don’t type', text: 'Choose an email from your connected Gmail or an SMS Nexora already imported, and the details fill in.' },
      { target: 'section.exp', title: 'Expiry reminders', text: 'For policies, licences and subscriptions: set the expiry date and when to be reminded. It also shows on the Calendar.' },
      { target: '.flags', title: 'Favorite, important, pin', text: 'Mark it now, or later from the item. "Show on Home" adds it to My Quick Access.' },
      { title: 'Your privacy 🔒', text: 'OTPs and verification codes are never saved. Tip: share a link from Chrome, Drive or Gmail to Nexora to save it straight away.' },
    ],
  },
  {
    key: 'link-detail',
    match: isLinkDetail,
    steps: [
      { target: '[aria-label="Status"]', title: 'Quick switches', text: 'Favorite, Important, Pinned and On Home, one tap each.' },
      { target: 'nx-back-header [aria-label="Share"]', title: 'Share', text: 'Send the title and link (or the saved message) to WhatsApp or any app. Your personal notes stay private.' },
      { target: 'section.exp', title: 'Renew', text: 'When you renew a policy or licence, tap "Mark as renewed" and pick the new date. The old date stays in the history.' },
    ],
  },
  {
    key: 'links-quick-access',
    match: (p) => p === '/links/quick-access',
    steps: [
      { title: 'My Quick Access 🏠', text: 'These items show on Home. Use the arrows to reorder, ✕ to remove, and the list below to add more.' },
      { target: '[aria-label="Share all quick links"]', title: 'Share them all', text: 'Send every quick link in one message.' },
    ],
  },
  {
    key: 'banks',
    match: (p) => p === '/finance/accounts',
    steps: [
      { target: '[aria-label="Your banks"]', title: 'Your banks', text: 'Each bank with the balance available, from your bank SMS. Tap a bank to see everything in it.' },
      { target: '[aria-label="Add account"]', title: 'Add an account', text: 'Add a bank account with its last 4 digits so alerts are matched to it.' },
    ],
  },
  {
    key: 'bank-detail',
    match: (p) => /^\/finance\/accounts\/[^/]+$/.test(p),
    steps: [
      { target: 'main .hero', title: 'Balance', text: 'Money available in this bank, and card dues if it has credit cards.' },
      { target: 'nx-bank-share', title: 'Share account details', text: 'Add the account number, IFSC and branch once (kept on this phone only), then share them to receive money.' },
      { target: '[aria-label="Share account number and IFSC"]', title: 'Share in one tap', text: 'Sends the account details of this bank to WhatsApp or any app.' },
      { target: 'nx-flip-card', title: 'Cards', text: 'This bank’s debit and credit cards. Tap a card to flip it; CVV and PINs need your fingerprint.' },
      { target: '[aria-label="Month summary"]', title: 'Transactions', text: 'Money in and out on this bank’s accounts and cards, month by month.' },
    ],
  },
  {
    key: 'share-app',
    match: (p) => p === '/settings/share-app',
    steps: [
      { target: '[aria-label="Version to share"]', title: 'Pick a version', text: 'The newest version is chosen. Only the latest versions can still be downloaded.' },
      { target: '#sa-text', title: 'Your message', text: 'What Nexora does, the download link and how to install. Change the words if you like.' },
      { target: 'button.share-main', title: 'Share', text: 'Send it on WhatsApp, SMS or email.' },
    ],
  },
  {
    key: 'admin-share-login',
    match: (p) => p === '/admin',
    steps: [
      { target: 'section.create', title: 'New users', text: 'After you create a user (or reset a password), a card lets you share the username, password, download link and about Nexora in one message.' },
      { target: 'button.share-login', title: 'Share login', text: 'Users still on the default password have this button, to send their sign-in details again.' },
    ],
  },
  {
    key: 'notes',
    match: (p) => p === '/notes',
    steps: [
      { title: 'Your notes 📝', text: 'Write notes with checklists, colours, files and reminders. They are private to your account and work offline too.' },
      { target: '[aria-label="New note"]', title: 'New note', text: 'Tap + to write a note. It saves by itself as you type.' },
      { target: '[aria-label="New voice note"]', title: 'Voice note', text: 'Tap the mic and just speak: your words are typed into a new note.' },
      { target: '[aria-label="Search notes"]', title: 'Search & sort', text: 'Find a note by its title, text or #tag. Sort by recently updated, date created or title.' },
      { target: '[aria-label="Note lists"]', title: 'Lists', text: 'Switch between All, Pinned, Favorites, Archived and Trash. Notes in Trash are deleted after 30 days.' },
      { target: '[aria-label="Quick filters"]', title: 'Quick filters', text: 'Tap a folder, category, tag or colour to show only those notes.' },
      { target: 'nx-note-card [aria-label^="Actions for"]', title: 'Note actions', text: 'Tap ⋮ to pin, favorite, archive, colour, share, set a reminder, move to a folder or delete.' },
      { target: '[aria-label="Folders, categories and tags"]', title: 'Organize', text: 'Create, rename or delete folders and categories, and tidy up your tags.' },
      { target: '[aria-label="Note reminders"]', title: 'Reminders', text: 'See every note with a reminder, and change or clear them.' },
    ],
  },
  {
    key: 'note-editor',
    match: (p) => p === '/notes/new' || /^\/notes\/[^/]+\/edit$/.test(p),
    steps: [
      { target: '[aria-label="Dictate by voice"]', title: 'Type by voice 🎤', text: 'Tap the mic and speak. Say "comma", "full stop" or "new line" for punctuation, and "checklist" or "bullet list" to start a list. Tap Stop or pause to finish.' },
      { target: '[aria-label="Formatting"]', title: 'Formatting', text: 'Bold, headings, bullet and numbered lists, checklists, alignment, text colour, highlight and links. Scroll the bar sideways for more.' },
      { target: '[aria-label="Save now"]', title: 'Autosave', text: 'Your note saves a second after you stop typing. The status shows Saving… then Saved. Tap ✓ to save straight away.' },
      { target: 'details.more', title: 'More options', text: 'Pick a colour, folder, category and tags, or set a reminder for this note.' },
      { target: 'section.files', title: 'Attachments', text: 'Add photos or PDFs. They are stored privately in your account.' },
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
  return toursFor(path)[0] ?? null;
}

/** Every tour of a screen, in order (a screen can have its own tour plus a "what's new" one). */
export function toursFor(path: string): Tour[] {
  const p = path.split('?')[0].split('#')[0];
  return TOURS.filter((t) => t.match(p));
}
