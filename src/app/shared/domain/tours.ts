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
  /** The same in Telugu. Button and tab names stay as they are on screen. */
  te: { title: string; text: string };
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

/** One chit group: /chit-groups/<id>, not its sub-pages. */
const isChitGroup = (p: string) => /^\/chit-groups\/[^/]+$/.test(p) && !['new', 'requests', 'reports'].includes(p.slice('/chit-groups/'.length));

/** Where Messages and AI chat are since 0.4.2. */
const BAR_STEPS: TourStep[] = [
  { target: 'nx-home a.msg', title: 'Messages 💬', text: 'Your SMS and e-mails, sorted for you, are here now. The red number shows unread messages.', te: { title: 'సందేశాలు 💬', text: 'మీ SMS, ఈమెయిల్‌లు విడివిడిగా సర్దిపెట్టి ఇప్పుడు ఇక్కడ ఉన్నాయి. ఎరుపు అంకె చదవని సందేశాల సంఖ్య.' } },
  { target: '[aria-label="Ask the AI assistant"]', title: 'AI Chat', text: 'Tap the round button in the middle to ask "How much did I spend on Swiggy this year?" or "Gmail password". Answers come from your own data.', te: { title: 'AI చాట్', text: 'మధ్యలోని గుండ్రటి బటన్ నొక్కి "ఈ సంవత్సరం Swiggy మీద ఎంత ఖర్చు చేశాను?" లాంటివి అడగండి. సమాధానాలు మీ సొంత వివరాల నుంచే వస్తాయి.' } },
];

/** Steps for what is new on Home in 0.3.7 (Quick add, Today, banks row, Smart Links, Quick Access). */
const HOME_NEW_STEPS: TourStep[] = [
  { target: 'nx-home [aria-label="Quick add"]', title: 'Quick add ➕', text: 'Add an expense, income, task, note, event, reminder, document, Smart Link or loan payment from one place.', te: { title: 'త్వరగా చేర్చండి ➕', text: 'ఖర్చు, ఆదాయం, పని, నోట్, ఈవెంట్, రిమైండర్, డాక్యుమెంట్, Smart Link లేదా లోన్ చెల్లింపు, అన్నీ ఒకే చోట నుంచి చేర్చండి.' } },
  { target: '[aria-label="Today\'s tasks"]', title: 'Today', text: 'Tasks due today and overdue. Tap the circle to tick one off.', te: { title: 'ఈరోజు', text: 'ఈరోజు చేయాల్సినవి, గడువు దాటిన పనులు. పూర్తయితే పక్కనున్న వృత్తం నొక్కండి.' } },
  { target: '[aria-label="Your banks"]', title: 'Your banks', text: 'Each bank with its balance. Tap a bank to see its accounts, cards and transactions.', te: { title: 'మీ బ్యాంకులు', text: 'ప్రతి బ్యాంకు, దాని బ్యాలెన్స్. ఖాతాలు, కార్డులు, లావాదేవీలు చూడటానికి బ్యాంకును నొక్కండి.' } },
  { target: 'a.qk[aria-label^="Smart Links"]', title: 'Smart Links', text: 'Keep Drive files, important emails, SMS, WhatsApp messages and websites in one place.', te: { title: 'Smart Links', text: 'Drive ఫైళ్లు, ముఖ్యమైన ఈమెయిల్‌లు, SMS, WhatsApp సందేశాలు, వెబ్‌సైట్లు ఒకే చోట ఉంచుకోండి.' } },
  { target: '[aria-label="My Quick Access"]', title: 'My Quick Access', text: 'Saved items you open most. One tap opens them.', te: { title: 'నా Quick Access', text: 'మీరు ఎక్కువగా తెరిచేవి. ఒక్కసారి నొక్కితే తెరుచుకుంటాయి.' } },
];

export const TOURS: Tour[] = [
  {
    key: 'home',
    match: (p) => p === '/tabs/home',
    steps: [
      { title: 'Welcome to Nexora 👋', text: 'A 30-second tour of the main screen. Tap Next to continue, or Skip anytime.', te: { title: 'Nexora కు స్వాగతం 👋', text: 'ముఖ్యమైన స్క్రీన్ గురించి 30 సెకన్ల పరిచయం. ముందుకు వెళ్లడానికి "తర్వాత" నొక్కండి, లేదా ఎప్పుడైనా దాటవేయండి.' } },
      { target: 'section.nx-hero.balance', title: 'Available balance', text: 'Money in your bank accounts minus credit card bills. Tap "Available Balance" to see each account and card. Tap a short amount such as ₹1.62L to see it in full.', te: { title: 'అందుబాటులో ఉన్న బ్యాలెన్స్', text: 'బ్యాంకు ఖాతాల్లోని డబ్బు నుంచి క్రెడిట్ కార్డ్ బిల్లులు తీసేసిన మొత్తం. ప్రతి ఖాతా, కార్డు చూడటానికి "Available Balance" నొక్కండి. ₹1.62L లాంటి మొత్తాన్ని నొక్కితే పూర్తిగా కనిపిస్తుంది.' } },
      { target: 'main .nx-grid-2', title: "This month's income & expenses", text: 'Updated automatically from your bank SMS and e-mails. Tap to open Finance.', te: { title: 'ఈ నెల ఆదాయం, ఖర్చులు', text: 'మీ బ్యాంకు SMS, ఈమెయిల్‌ల నుంచి దానంతట అదే అప్‌డేట్ అవుతుంది. Finance తెరవడానికి నొక్కండి.' } },
      ...HOME_NEW_STEPS,
      ...BAR_STEPS,
      { target: 'ion-tab-bar', title: 'Main sections', text: 'Home, Finance, AI Chat, Calendar and Profile. Each shows its own short tour the first time.', te: { title: 'ముఖ్య విభాగాలు', text: 'Home, Finance, AI Chat, Calendar, Profile. ప్రతి దానిలో మొదటిసారి ఒక చిన్న పరిచయం కనిపిస్తుంది.' } },
    ],
    covers: ['home-new-0.3.7', 'home-new-0.4.2'],
  },
  {
    // The bottom bar changed in 0.4.2: Messages moved to the top of Home, AI chat to the middle.
    key: 'home-new-0.4.2',
    match: (p) => p === '/tabs/home',
    needsTarget: true,
    steps: [{ title: 'New places ✨', text: 'Messages and AI chat have moved. A quick look:', te: { title: 'కొత్త చోట్లు ✨', text: 'Messages, AI చాట్ చోటు మారాయి. ఒకసారి చూద్దాం:' } }, ...BAR_STEPS],
  },
  {
    // People who already took the Home tour see only what is new.
    key: 'home-new-0.3.7',
    match: (p) => p === '/tabs/home',
    needsTarget: true,
    steps: [{ title: "What's new ✨", text: 'Quick add, Tasks, banks on Home, Smart Links and My Quick Access. A quick look:', te: { title: 'కొత్తవి ఏమిటి ✨', text: 'Quick add, Tasks, Home లో బ్యాంకులు, Smart Links, My Quick Access. ఒకసారి చూద్దాం:' } }, ...HOME_NEW_STEPS],
  },
  {
    key: 'messages',
    match: (p) => p === '/tabs/messages',
    steps: [
      { target: '[aria-label="Message source"]', title: 'Money messages only', text: 'Bank alerts, bills, reminders and OTPs. Promotions and personal chats are left out. Switch between All, Email and SMS here.', te: { title: 'డబ్బు సందేశాలు మాత్రమే', text: 'బ్యాంకు అలర్ట్‌లు, బిల్లులు, రిమైండర్లు, OTPలు. ప్రకటనలు, వ్యక్తిగత చాట్‌లు ఇక్కడ ఉండవు. All, Email, SMS మధ్య ఇక్కడ మారండి.' } },
      { target: '[aria-label="Refresh messages"]', title: 'Refresh', text: 'Reads new SMS from your phone and updates the list.', te: { title: 'రిఫ్రెష్', text: 'మీ ఫోన్ నుంచి కొత్త SMS చదివి జాబితాను అప్‌డేట్ చేస్తుంది.' } },
      { target: '[aria-label="Search messages"]', title: 'Search', text: 'Search by name, bank or amount, for example "Susmitha" or "₹1,250".', te: { title: 'వెతకండి', text: 'పేరు, బ్యాంకు లేదా మొత్తంతో వెతకండి. ఉదా: "Susmitha" లేదా "₹1,250".' } },
      { target: '[aria-label="Recycle bin"]', title: 'Recycle bin', text: 'Deleted messages wait here so you can restore them.', te: { title: 'రీసైకిల్ బిన్', text: 'తొలగించిన సందేశాలు ఇక్కడ ఉంటాయి. కావాలంటే తిరిగి తెచ్చుకోవచ్చు.' } },
      { target: 'main .nx-list', title: 'Categories', text: 'Messages are sorted for you. Open one and swipe left or right to move between messages.', te: { title: 'వర్గాలు', text: 'సందేశాలను యాప్ మీ కోసం విడదీస్తుంది. ఒకటి తెరిచి, ఎడమకు లేదా కుడికి జరిపితే మిగతావి చూడవచ్చు.' } },
    ],
  },
  {
    key: 'finance',
    match: (p) => p === '/tabs/finance',
    steps: [
      { target: 'main .nx-hero', title: 'Month summary', text: 'Income, expenses and savings for the month. Use the arrows to see earlier months.', te: { title: 'నెల సారాంశం', text: 'ఈ నెల ఆదాయం, ఖర్చులు, పొదుపు. పాత నెలలు చూడటానికి బాణాలు వాడండి.' } },
      { target: '[aria-label="Finance sections"]', title: 'Shortcuts', text: 'Cards, budgets, monthly report, net worth and more.', te: { title: 'షార్ట్‌కట్‌లు', text: 'కార్డులు, బడ్జెట్‌లు, నెలవారీ రిపోర్ట్, నికర ఆస్తి, ఇంకా మరెన్నో.' } },
      { target: '[aria-label="Transaction type"]', title: 'Filter', text: 'Show only income, expenses, transfers, or items to review.', te: { title: 'ఫిల్టర్', text: 'ఆదాయం, ఖర్చులు, బదిలీలు లేదా పరిశీలించాల్సినవి మాత్రమే చూడండి.' } },
      { target: '[aria-label="Search transactions"]', title: 'Search', text: 'Find a payee, bank, reference or an exact amount like "500".', te: { title: 'వెతకండి', text: 'డబ్బు తీసుకున్న వ్యక్తి, బ్యాంకు, రిఫరెన్స్ లేదా "500" లాంటి ఖచ్చితమైన మొత్తంతో వెతకండి.' } },
      { target: 'main .nx-list', title: 'Your transactions', text: 'Tap one to set its category (Family, Groceries…). Nexora then remembers it for that person or shop.', te: { title: 'మీ లావాదేవీలు', text: 'ఒకదాన్ని నొక్కి దాని వర్గం (Family, Groceries…) ఎంచుకోండి. ఆ వ్యక్తికి లేదా షాపుకు Nexora దాన్ని గుర్తుంచుకుంటుంది.' } },
    ],
  },
  {
    key: 'calendar',
    match: (p) => p === '/tabs/calendar',
    steps: [
      { target: '[aria-label="Month calendar"]', title: 'Due dates', text: 'Dots show bills, EMIs, premiums and renewals: red overdue, yellow due today, purple upcoming, green paid.', te: { title: 'గడువు తేదీలు', text: 'చుక్కలు బిల్లులు, EMIలు, ప్రీమియంలు, రెన్యువల్స్ చూపిస్తాయి: ఎరుపు గడువు దాటింది, పసుపు ఈరోజు, ఊదా రాబోయేవి, ఆకుపచ్చ కట్టేశారు.' } },
      { target: '[aria-label="Which reminders"]', title: 'Today or All', text: 'See the selected day, or every reminder at once.', te: { title: 'ఈరోజు లేదా అన్నీ', text: 'ఎంచుకున్న రోజువి, లేదా అన్ని రిమైండర్లూ ఒకేసారి చూడండి.' } },
      { target: 'main .nx-list', title: 'Update any item', text: 'Tap ⋮ on an item to Mark paid, Mark unpaid, stop a non-recurring item, or hide it.', te: { title: 'ఏదైనా అప్‌డేట్ చేయండి', text: '⋮ నొక్కి కట్టినట్లు లేదా కట్టనట్లు గుర్తించండి, మళ్లీ రానిదాన్ని ఆపండి, లేదా దాచండి.' } },
      { target: '[aria-label="Add reminder"]', title: 'Your own reminders', text: 'Add personal reminders like "Vehicle PUC renewal".', te: { title: 'మీ సొంత రిమైండర్లు', text: '"Vehicle PUC renewal" లాంటి సొంత రిమైండర్లు చేర్చండి.' } },
    ],
  },
  {
    key: 'profile',
    match: (p) => p === '/tabs/profile',
    steps: [
      { target: 'main nav', title: 'Settings & tools', text: 'Passwords, categories, accounts, notifications, privacy, data export and app settings (text size, theme).', te: { title: 'సెట్టింగ్‌లు, టూల్స్', text: 'పాస్‌వర్డ్‌లు, వర్గాలు, ఖాతాలు, నోటిఫికేషన్లు, ప్రైవసీ, డేటా ఎక్స్‌పోర్ట్, యాప్ సెట్టింగ్‌లు (అక్షరాల సైజు, థీమ్).' } },
      { title: 'Tips', text: 'You can replay these tours anytime from App Settings → "Show tips again".', te: { title: 'చిట్కాలు', text: 'ఈ పరిచయాలను ఎప్పుడైనా App Settings → "Show tips again" నుంచి మళ్లీ చూడవచ్చు.' } },
    ],
  },
  {
    key: 'tasks',
    match: (p) => p === '/tasks',
    steps: [
      { title: 'Tasks ✅', text: 'Your to-dos for today and later, with priorities, repeats and reminders.', te: { title: 'పనులు ✅', text: 'ఈరోజు, తర్వాత చేయాల్సిన పనులు. ప్రాధాన్యత, పునరావృతం, రిమైండర్లు పెట్టుకోవచ్చు.' } },
      { target: '[aria-label="Add a task for today"]', title: 'Add in one line', text: 'Type and press Add: it is due today. Use + for a date, time, repeat or reminder.', te: { title: 'ఒక్క లైనులో చేర్చండి', text: 'టైప్ చేసి Add నొక్కండి: అది ఈరోజు పనిగా చేరుతుంది. తేదీ, సమయం, పునరావృతం లేదా రిమైండర్ కోసం + వాడండి.' } },
      { target: 'nx-task-row .tick', title: 'Tick it off', text: 'Tap the circle when it is done. A repeating task moves to its next date; Undo is on the message.', te: { title: 'పూర్తయినట్లు గుర్తించండి', text: 'పని పూర్తయితే వృత్తం నొక్కండి. మళ్లీ మళ్లీ వచ్చే పని తర్వాతి తేదీకి మారుతుంది. పొరపాటైతే సందేశంలోని Undo నొక్కండి.' } },
      { target: '[aria-label="Task lists"]', title: 'Lists', text: 'Today (with overdue), Upcoming, No date, All open, and Completed: the history of everything you finished.', te: { title: 'జాబితాలు', text: 'ఈరోజు (గడువు దాటినవి సహా), రాబోయేవి, తేదీ లేనివి, పూర్తికానివి అన్నీ, పూర్తయినవి.' } },
      { target: '[aria-label="Task filters"]', title: 'Search & filter', text: 'Find tasks by word, category or priority.', te: { title: 'వెతకండి, ఫిల్టర్ చేయండి', text: 'పదం, వర్గం లేదా ప్రాధాన్యతతో పనులను వెతకండి.' } },
      { target: '[aria-label="New task"]', title: 'New task', text: 'Add a task with date, time, priority, category, repeat and reminder.', te: { title: 'కొత్త పని', text: 'తేదీ, సమయం, ప్రాధాన్యత, వర్గం, పునరావృతం, రిమైండర్‌తో పని చేర్చండి.' } },
    ],
  },
  {
    key: 'task-form',
    match: (p) => p === '/tasks/new',
    steps: [
      { target: '[aria-label="Due date"]', title: 'When', text: 'Today, tomorrow, any date, or no date. Add a time if it matters.', te: { title: 'ఎప్పుడు', text: 'ఈరోజు, రేపు, ఏదైనా తేదీ, లేదా తేదీ లేకుండా. అవసరమైతే సమయం కూడా ఇవ్వండి.' } },
      { target: '[aria-label="Priority"]', title: 'Priority', text: 'High-priority tasks show a red flag and come first.', te: { title: 'ప్రాధాన్యత', text: 'ఎక్కువ ప్రాధాన్యత ఉన్న పనులు ఎర్ర జెండాతో ముందుగా కనిపిస్తాయి.' } },
      { target: '#tf-rep', title: 'Repeat', text: 'Daily, weekly (pick the days), monthly or yearly, every 1 or more. Past times you did it stay in the history.', te: { title: 'పునరావృతం', text: 'రోజూ, వారానికి (రోజులు ఎంచుకోండి), నెలకు లేదా సంవత్సరానికి. ఇంతకుముందు చేసినవి హిస్టరీలో ఉంటాయి.' } },
      { title: 'Reminder 🔔', text: 'The phone reminds you at the time (or 9:00 AM), or earlier if you choose. Morning and evening summaries are in Settings → Notifications.', te: { title: 'రిమైండర్ 🔔', text: 'పెట్టిన సమయానికి (లేదా ఉదయం 9:00కి) ఫోన్ గుర్తు చేస్తుంది. కావాలంటే ముందే గుర్తు చేయమనవచ్చు. ఉదయం, సాయంత్రం సారాంశాలు Settings → Notifications లో ఉన్నాయి.' } },
    ],
  },
  {
    key: 'reports',
    match: (p) => p === '/reports',
    steps: [
      { title: 'Reports 📊', text: 'Every summary and report in one place: today, this week, monthly, budgets, upcoming payments, lending, chits, interest and tasks.', te: { title: 'రిపోర్టులు 📊', text: 'అన్ని సారాంశాలు, రిపోర్టులు ఒకే చోట: ఈరోజు, ఈ వారం, నెలవారీ, బడ్జెట్‌లు, రాబోయే చెల్లింపులు, అప్పులు, చిట్‌లు, వడ్డీ, పనులు.' } },
      { target: '[aria-label="Money reports"]', title: 'Money', text: 'Budgets month by month, payments due in the next 7, 30 or 90 days, and your lending, chit and interest records. Most can be downloaded as CSV for Excel.', te: { title: 'డబ్బు', text: 'నెలవారీ బడ్జెట్‌లు, రాబోయే 7, 30 లేదా 90 రోజుల్లో కట్టాల్సినవి, అప్పులు, చిట్‌లు, వడ్డీ వివరాలు. చాలావరకు Excel కోసం CSV గా డౌన్‌లోడ్ చేసుకోవచ్చు.' } },
      { target: '[aria-label="Tasks reports"]', title: 'Tasks', text: 'How many tasks you finished, on time or late, by day and category.', te: { title: 'పనులు', text: 'ఎన్ని పనులు సమయానికి లేదా ఆలస్యంగా పూర్తి చేశారో, రోజు, వర్గం వారీగా చూడండి.' } },
      { title: 'Weekly summary', text: 'Turn on a Sunday summary of your week in Settings → Notifications.', te: { title: 'వారపు సారాంశం', text: 'ఆదివారం వారపు సారాంశం కావాలంటే Settings → Notifications లో ఆన్ చేయండి.' } },
    ],
  },
  {
    key: 'analytics',
    match: (p) => p === '/analytics',
    steps: [
      { title: 'Analytics 📊', text: 'Where your money goes, month by month. Use the arrows at the top to change the month.', te: { title: 'విశ్లేషణ 📊', text: 'మీ డబ్బు ఎక్కడికి వెళ్తోందో నెలవారీగా చూడండి. నెల మార్చడానికి పైనున్న బాణాలు వాడండి.' } },
      { target: '[aria-label="Analytics views"]', title: 'Views', text: 'Overview, every expense category, income sources and your budgets.', te: { title: 'వీక్షణలు', text: 'మొత్తం సారాంశం, ప్రతి ఖర్చు వర్గం, ఆదాయ మార్గాలు, మీ బడ్జెట్‌లు.' } },
      { target: '[aria-label="Monthly comparison"]', title: 'Monthly comparison', text: 'Tap a bar to see that month. Switch between expense and income.', te: { title: 'నెలల పోలిక', text: 'ఆ నెల చూడటానికి బార్ నొక్కండి. ఖర్చు, ఆదాయం మధ్య మారవచ్చు.' } },
    ],
  },
  {
    key: 'goals',
    match: (p) => p === '/goals',
    steps: [
      { title: 'My Goals 🎯', text: 'Save for a car, a house, a trip or an emergency fund. Small steps, big dreams.', te: { title: 'నా లక్ష్యాలు 🎯', text: 'కారు, ఇల్లు, ప్రయాణం లేదా అత్యవసర నిధి కోసం పొదుపు చేయండి. చిన్న అడుగులు, పెద్ద కలలు.' } },
      { target: '[aria-label="Goals"]', title: 'Your goals', text: 'Tap a goal to add or take out money, and to see how much to save each month.', te: { title: 'మీ లక్ష్యాలు', text: 'లక్ష్యాన్ని నొక్కి డబ్బు చేర్చండి లేదా తీయండి. నెలకు ఎంత పొదుపు చేయాలో కూడా కనిపిస్తుంది.' } },
    ],
  },
  {
    key: 'calculator',
    match: (p) => p === '/calculator',
    steps: [
      { title: 'Calculator 🧮', text: 'A quick calculator, plus EMI, SIP, FD / RD and GST calculators. Everything stays on your phone.', te: { title: 'క్యాలిక్యులేటర్ 🧮', text: 'మామూలు క్యాలిక్యులేటర్, EMI, SIP, FD / RD, GST క్యాలిక్యులేటర్లు. అన్నీ మీ ఫోన్‌లోనే ఉంటాయి.' } },
      { target: '[aria-label="Calculators"]', title: 'Pick a calculator', text: 'Basic keeps a history of your sums. EMI shows the interest and a year-by-year schedule. Drag the sliders to try different numbers.', te: { title: 'క్యాలిక్యులేటర్ ఎంచుకోండి', text: 'Basic మీ లెక్కల హిస్టరీ ఉంచుతుంది. EMI వడ్డీని, సంవత్సరాల వారీ షెడ్యూల్‌ను చూపిస్తుంది. వేరే అంకెల కోసం స్లైడర్లు జరపండి.' } },
    ],
  },
  {
    key: 'rentals',
    match: (p) => p === '/rentals',
    steps: [
      { title: 'Rental Manager 🏠', text: 'Properties, units, tenants and rent in one place. Free, like the rest of Nexora.', te: { title: 'Rental Manager 🏠', text: 'ఇళ్లు, యూనిట్లు, అద్దెదారులు, అద్దె అన్నీ ఒకే చోట. మిగతా Nexora లాగే ఉచితం.' } },
      { title: 'How it works', text: 'Add a property and its units, then start an agreement with the tenants. Rent for each period is created 10 days before it is due, once only.', te: { title: 'ఎలా పనిచేస్తుంది', text: 'ఇల్లు, దాని యూనిట్లు చేర్చి, అద్దెదారులతో ఒప్పందం మొదలుపెట్టండి. ప్రతి కాలానికి అద్దె, గడువుకు 10 రోజుల ముందు, ఒక్కసారి మాత్రమే తయారవుతుంది.' } },
      { title: 'Payments', text: 'Record cash straight away. For UPI or bank transfers, save the reference ID and mark it verified after you see it in your own bank app. Part payments and advances are handled for you.', te: { title: 'చెల్లింపులు', text: 'నగదు అయితే వెంటనే నమోదు చేయండి. UPI లేదా బ్యాంకు బదిలీ అయితే రిఫరెన్స్ ID సేవ్ చేసి, మీ బ్యాంకు యాప్‌లో చూశాక ధృవీకరించినట్లు గుర్తించండి. కొంత చెల్లింపులు, అడ్వాన్సులను యాప్ చూసుకుంటుంది.' } },
    ],
  },
  {
    key: 'medicines',
    match: (p) => p === '/medicines',
    steps: [
      { title: 'Medicine Manager 💊', text: 'Keep medicine details, your cabinet and expiry dates in one place. It stores and finds information; it never tells you what to take.', te: { title: 'Medicine Manager 💊', text: 'మందుల వివరాలు, మీ దగ్గరున్న మందులు, గడువు తేదీలు ఒకే చోట. ఇది సమాచారం ఉంచి చూపిస్తుంది, ఏ మందు వేసుకోవాలో ఎప్పుడూ చెప్పదు.' } },
      { target: '[aria-label="Quick actions"]', title: 'Quick actions', text: 'Add a medicine, read a label with the camera, or ask in English or Telugu. Photos and questions about medicines are read on your phone.', te: { title: 'త్వరిత పనులు', text: 'మందు చేర్చండి, కెమెరాతో లేబుల్ చదవండి, లేదా ఇంగ్లిష్ / తెలుగులో అడగండి. మందుల ఫోటోలు, ప్రశ్నలు మీ ఫోన్‌లోనే చదవబడతాయి.' } },
      { title: 'Check the source', text: 'What you type is marked "Unverified" until you check it against the label or an official source. Ask a doctor or pharmacist before taking any medicine.', te: { title: 'మూలాన్ని సరిచూడండి', text: 'మీరు టైప్ చేసినది లేబుల్ లేదా అధికారిక మూలంతో సరిచూసే వరకు "Unverified" గా ఉంటుంది. ఏ మందైనా వేసుకునే ముందు డాక్టర్ లేదా ఫార్మసిస్ట్‌ను అడగండి.' } },
    ],
  },
  {
    key: 'chits',
    match: (p) => p === '/chits',
    steps: [
      { title: 'Chit Funds 🤝', text: 'Keep track of the chits you pay into: instalments, due dates and your payout.', te: { title: 'చిట్ ఫండ్స్ 🤝', text: 'మీరు కట్టే చిట్‌ల వాయిదాలు, గడువు తేదీలు, మీకు వచ్చిన మొత్తం ఇక్కడ చూసుకోండి.' } },
      { target: '[aria-label="Add chit"]', title: 'Add a chit you joined', text: 'Enter the chit value, months, instalment and due day. Nexora works out the dates and can remind you.', te: { title: 'మీరు చేరిన చిట్‌ను చేర్చండి', text: 'చిట్ విలువ, నెలలు, వాయిదా, కట్టాల్సిన రోజు ఇవ్వండి. తేదీలను Nexora లెక్కిస్తుంది, కావాలంటే గుర్తు చేస్తుంది.' } },
      { target: 'nx-chits a.run', title: 'Do you run a chit?', text: 'If you are the foreman, open "Chit groups you run" to manage members, collections, lifting requests and results.', te: { title: 'మీరు చిట్ నడుపుతున్నారా?', text: 'మీరు ఫోర్‌మన్ అయితే "Chit groups you run" తెరవండి. సభ్యులు, వసూళ్లు, అభ్యర్థనలు, ఫలితాలు అక్కడ ఉంటాయి.' } },
    ],
  },
  {
    key: 'chit-groups',
    match: (p) => p === '/chit-groups',
    needsTarget: true,
    steps: [
      { title: 'Chit groups you run 👥', text: 'In short: 1) create a draft, 2) add all members, 3) activate, 4) collect instalments each month, 5) record and publish who lifted.', te: { title: 'మీరు నడిపే చిట్ గ్రూపులు 👥', text: 'క్లుప్తంగా: 1) డ్రాఫ్ట్ చేయండి, 2) సభ్యులందరినీ చేర్చండి, 3) యాక్టివేట్ చేయండి, 4) ప్రతి నెలా వాయిదాలు వసూలు చేయండి, 5) ఎవరు ఎత్తుకున్నారో నమోదు చేసి ప్రచురించండి.' } },
      { target: 'nx-chit-groups a[href="/chit-groups/new"]', title: 'Start here', text: 'Create a group. It stays a draft, and members cannot see it, until you activate it.', te: { title: 'ఇక్కడ మొదలుపెట్టండి', text: 'కొత్త గ్రూప్ చేయండి. మీరు యాక్టివేట్ చేసే వరకు అది డ్రాఫ్ట్‌గా ఉంటుంది, సభ్యులకు కనిపించదు.' } },
      { target: 'nx-chit-groups a[href="/chit-groups/requests"]', title: 'Requests', text: 'Members ask for a coming month here. You review, approve, waitlist or reject.', te: { title: 'అభ్యర్థనలు', text: 'రాబోయే నెల కోసం సభ్యులు ఇక్కడ అడుగుతారు. మీరు పరిశీలించి అంగీకరించవచ్చు, వెయిటింగ్‌లో ఉంచవచ్చు లేదా తిరస్కరించవచ్చు.' } },
      { target: 'nx-chit-groups a[href="/chit-groups/reports"]', title: 'Reports', text: 'Collected, pending, overdue and payouts for any dates, as PDF or Excel.', te: { title: 'రిపోర్టులు', text: 'ఏ తేదీలకైనా వసూలైనవి, పెండింగ్, గడువు దాటినవి, చెల్లింపులు PDF లేదా Excel లో తీసుకోండి.' } },
    ],
  },
  {
    key: 'chit-group-form',
    match: (p) => p === '/chit-groups/new',
    steps: [
      { target: '#g-name', title: 'Name and code', text: 'The group name members will see, and a short code such as LC-10.', te: { title: 'పేరు, కోడ్', text: 'సభ్యులకు కనిపించే గ్రూప్ పేరు, LC-10 లాంటి చిన్న కోడ్ ఇవ్వండి.' } },
      { target: '#g-val', title: 'Amounts', text: 'Members × monthly instalment should equal the chit value. Example: 10 members × ₹10,000 = ₹1,00,000, for 10 months.', te: { title: 'మొత్తాలు', text: 'సభ్యులు × నెల వాయిదా = చిట్ విలువ కావాలి. ఉదా: 10 మంది × ₹10,000 = ₹1,00,000, 10 నెలలు.' } },
      { target: '#g-due', title: 'Two days each month', text: 'The day instalments are due, and the day of the auction or lifting.', te: { title: 'నెలలో రెండు రోజులు', text: 'వాయిదా కట్టాల్సిన రోజు, వేలం లేదా చిట్ ఎత్తే రోజు.' } },
      { target: '#r-scheme_type', title: 'Money rules', text: 'How the member is chosen, discount, commission, dividend and payout. Choose each one exactly as in your chit agreement.', te: { title: 'డబ్బు నియమాలు', text: 'సభ్యుడి ఎంపిక, డిస్కౌంట్, కమిషన్, డివిడెండ్, చెల్లింపు. ప్రతిదీ మీ చిట్ ఒప్పందంలో ఉన్నట్టే ఎంచుకోండి.' } },
      { target: '#g-min', title: 'Who may ask to lift', text: 'For example: 2 instalments paid first, and requests close 3 days before lifting.', te: { title: 'ఎవరు అడగవచ్చు', text: 'ఉదా: ముందుగా 2 వాయిదాలు కట్టి ఉండాలి, చిట్ ఎత్తే తేదీకి 3 రోజుల ముందు అభ్యర్థనలు ముగుస్తాయి.' } },
      { target: '#g-terms', title: 'Terms', text: 'Write the conditions. Members must accept them when they ask to lift.', te: { title: 'షరతులు', text: 'షరతులు రాయండి. చిట్ కోసం అడిగేటప్పుడు సభ్యులు వీటిని అంగీకరించాలి.' } },
      { target: '#g-reg', title: 'Registration', text: 'Record the sanction or registration details. Nexora keeps the record only: it does not register the chit.', te: { title: 'రిజిస్ట్రేషన్', text: 'అనుమతి లేదా రిజిస్ట్రేషన్ వివరాలు ఇవ్వండి. Nexora వివరాలు మాత్రమే ఉంచుతుంది, చిట్‌ను రిజిస్టర్ చేయదు.' } },
      { target: 'nx-chit-group-form button[type=submit]', title: 'Save as draft', text: 'You can still change everything. The rules are fixed only when you activate.', te: { title: 'డ్రాఫ్ట్‌గా సేవ్ చేయండి', text: 'ఇంకా అన్నీ మార్చుకోవచ్చు. యాక్టివేట్ చేశాకే నియమాలు స్థిరమవుతాయి.' } },
    ],
  },
  {
    key: 'chit-group-draft',
    match: isChitGroup,
    needsTarget: true,
    steps: [
      { target: 'nx-chit-group main[data-status=draft] [role=tablist]', title: 'Next: add members', text: 'Open Members and add them one by one, or import a list. Every seat must be filled.', te: { title: 'తర్వాత: సభ్యులను చేర్చండి', text: 'Members తెరిచి ఒక్కొక్కరిని చేర్చండి, లేదా జాబితాను ఇంపోర్ట్ చేయండి. అన్ని స్థానాలూ నిండాలి.' } },
      { target: 'nx-chit-group [aria-label="Before you activate"]', title: 'Then activate', text: 'This card lists what is still missing. When nothing is left, tick the confirmation and activate. After that the amounts, rules and members cannot change.', te: { title: 'ఆ తర్వాత యాక్టివేట్ చేయండి', text: 'ఇంకా ఏమి కావాలో ఈ కార్డు చూపిస్తుంది. అన్నీ పూర్తయ్యాక బాక్స్ టిక్ చేసి యాక్టివేట్ చేయండి. తర్వాత మొత్తాలు, నియమాలు, సభ్యులను మార్చలేరు.' } },
    ],
  },
  {
    key: 'chit-group-active',
    match: isChitGroup,
    needsTarget: true,
    steps: [
      { target: 'nx-chit-group main[data-status=active] [role=tablist]', title: 'Every month', text: 'Payments: tap a member to record the instalment. Lifting: record the result after the auction, then publish it. History: every change, with who made it.', te: { title: 'ప్రతి నెలా', text: 'Payments: సభ్యుడి పేరు నొక్కి వాయిదా నమోదు చేయండి. Lifting: వేలం తర్వాత ఫలితం నమోదు చేసి ప్రచురించండి. History: ప్రతి మార్పు, ఎవరు చేశారో.' } },
      { target: 'nx-chit-group main[data-status=active] .nx-hero', title: 'The group so far', text: 'Collected, overdue and how many months have a published result.', te: { title: 'ఇప్పటివరకు గ్రూప్', text: 'వసూలైనది, గడువు దాటినది, ఎన్ని నెలల ఫలితాలు ప్రచురించారో ఇక్కడ ఉంటుంది.' } },
    ],
  },
  {
    key: 'chit-member-form',
    match: (p) => /^\/chit-groups\/[^/]+\/members\/new$/.test(p),
    steps: [
      { target: '#m-name', title: 'Member details', text: 'Name and mobile number. The member number and ID are filled in for you if you leave them empty.', te: { title: 'సభ్యుడి వివరాలు', text: 'పేరు, మొబైల్ నంబర్ ఇవ్వండి. సభ్యుడి నంబర్, ID ఖాళీగా వదిలేస్తే యాప్ నింపుతుంది.' } },
      { target: 'nx-chit-member-form [role=radiogroup]', title: 'Customer login', text: 'Choose Yes to let this member see their own chit. They set their own password, and you never see it.', te: { title: 'కస్టమర్ లాగిన్', text: 'సభ్యుడు తన చిట్‌ను చూడాలంటే Yes ఎంచుకోండి. పాస్‌వర్డ్ వాళ్లే పెట్టుకుంటారు, అది మీకు కనిపించదు.' } },
    ],
  },
  {
    key: 'chit-result',
    match: (p) => /^\/chit-groups\/[^/]+\/result\/[^/]+$/.test(p),
    needsTarget: true,
    steps: [
      { target: '#rs-mem', title: 'Who lifted', text: 'Choose the member, the date and how they were chosen. Enter the winning bid if there was one.', te: { title: 'ఎవరు ఎత్తుకున్నారు', text: 'సభ్యుడు, తేదీ, ఎంపిక విధానం ఇవ్వండి. వేలం అయితే గెలిచిన పాట మొత్తం ఇవ్వండి.' } },
      { target: 'nx-chit-result button[type=submit]', title: 'Draft, then publish', text: 'Check the dividend and payout worked out from your rules and save the draft. Members see nothing until you publish.', te: { title: 'ముందు డ్రాఫ్ట్, తర్వాత ప్రచురణ', text: 'మీ నియమాల ప్రకారం వచ్చిన డివిడెండ్, చెల్లింపు సరిచూసి డ్రాఫ్ట్ సేవ్ చేయండి. మీరు ప్రచురించే వరకు సభ్యులకు ఏమీ కనిపించదు.' } },
    ],
  },
  {
    key: 'chit-requests',
    match: (p) => p === '/chit-groups/requests',
    steps: [
      { title: 'Lifting requests ✋', text: 'Open a request to see the member’s payments and whether they meet your rules, then decide. Your remarks are shown to the member.', te: { title: 'చిట్ అభ్యర్థనలు ✋', text: 'అభ్యర్థన తెరిస్తే సభ్యుడి చెల్లింపులు, మీ నియమాలకు సరిపోతారో లేదో కనిపిస్తుంది. చూసి నిర్ణయించండి. మీ వ్యాఖ్యలు సభ్యుడికి కనిపిస్తాయి.' } },
      { title: 'Approved is not the result', text: 'Approving does not give the month to the member. After the auction or draw, record and publish the official result in the group.', te: { title: 'అంగీకారం అంటే ఫలితం కాదు', text: 'అంగీకరిస్తే ఆ నెల సభ్యుడికి వచ్చినట్లు కాదు. వేలం లేదా డ్రా తర్వాత, గ్రూప్‌లో అధికారిక ఫలితాన్ని నమోదు చేసి ప్రచురించండి.' } },
    ],
  },
  {
    key: 'my-chits',
    match: (p) => p === '/portal/chits',
    needsTarget: true,
    steps: [
      { target: 'nx-portal-chits .nx-hero', title: 'My chits', text: 'What you need to pay now in all your groups, and what you have paid.', te: { title: 'నా చిట్‌లు', text: 'మీ అన్ని గ్రూపుల్లో ఇప్పుడు కట్టాల్సినది, ఇప్పటివరకు కట్టినది.' } },
      { target: 'nx-portal-chits a.gr', title: 'Your group', text: 'Tap it for instalments and receipts, past lifting results, and the coming months.', te: { title: 'మీ గ్రూప్', text: 'వాయిదాలు, రసీదులు, పాత ఫలితాలు, రాబోయే నెలల కోసం దీన్ని నొక్కండి.' } },
      { target: 'nx-portal-chits a[href="/portal/chit-requests"]', title: 'My requests', text: 'The months you asked for and the foreman’s answer.', te: { title: 'నా అభ్యర్థనలు', text: 'మీరు అడిగిన నెలలు, ఫోర్‌మన్ ఇచ్చిన సమాధానం.' } },
    ],
  },
  {
    key: 'my-chit-request',
    match: (p) => /^\/portal\/chits\/[^/]+\/request$/.test(p),
    needsTarget: true,
    steps: [
      { target: 'nx-portal-chit-request .months label:not(.off)', title: 'Choose a month', text: 'Months you cannot ask for show the reason.', te: { title: 'నెల ఎంచుకోండి', text: 'అడగడానికి వీలులేని నెలల దగ్గర కారణం కనిపిస్తుంది.' } },
      { target: '#lr-why', title: 'Give the reason', text: 'The foreman reads this. Then accept the terms and submit.', te: { title: 'కారణం రాయండి', text: 'దీన్ని ఫోర్‌మన్ చదువుతారు. తర్వాత షరతులు అంగీకరించి పంపండి.' } },
      { title: 'A request is not a confirmation', text: 'The final result follows your chit agreement and appears in Lifting history once it is published.', te: { title: 'అభ్యర్థన అంటే నిర్ధారణ కాదు', text: 'తుది ఫలితం మీ చిట్ ఒప్పందం ప్రకారం ఉంటుంది. ప్రచురించాక Lifting history లో కనిపిస్తుంది.' } },
    ],
  },
  {
    key: 'card-emis',
    match: (p) => /^\/finance\/cards\/[^/]+$/.test(p) && p !== '/finance/cards/new',
    needsTarget: true,
    steps: [
      { target: '[aria-label="Card EMIs"]', title: 'Card EMIs', text: 'Bought something on EMI? Add it here, or open the purchase and tap "Convert to EMI". Only the monthly EMI then counts in the payable.', te: { title: 'కార్డ్ EMIలు', text: 'EMI మీద ఏదైనా కొన్నారా? ఇక్కడ చేర్చండి, లేదా ఆ కొనుగోలు తెరిచి "Convert to EMI" నొక్కండి. అప్పుడు కట్టాల్సిన దానిలో నెల EMI మాత్రమే లెక్కిస్తారు.' } },
      { title: 'Refunds', text: 'Refunds on a credit card do not reduce the payable: only bill payments do, until the bank adjusts the refund in a statement.', te: { title: 'రీఫండ్‌లు', text: 'క్రెడిట్ కార్డ్ రీఫండ్ వల్ల కట్టాల్సిన మొత్తం తగ్గదు. బ్యాంకు స్టేట్‌మెంట్‌లో సర్దే వరకు బిల్లు చెల్లింపులు మాత్రమే తగ్గిస్తాయి.' } },
    ],
  },
  {
    key: 'smart-links',
    match: (p) => p === '/links',
    steps: [
      { title: 'Smart Links 🔖', text: 'Save Google Drive files, important emails, SMS and WhatsApp messages, websites and documents, and open them in one tap. Only the link or text you save is kept; nothing is copied.', te: { title: 'Smart Links 🔖', text: 'Google Drive ఫైళ్లు, ముఖ్యమైన ఈమెయిల్‌లు, SMS, WhatsApp సందేశాలు, వెబ్‌సైట్లు, డాక్యుమెంట్లు సేవ్ చేసి ఒక్క నొక్కుతో తెరవండి. మీరు సేవ్ చేసిన లింక్ లేదా టెక్స్ట్ మాత్రమే ఉంటుంది, ఇంకేదీ కాపీ కాదు.' } },
      { target: '[aria-label="Quick add"]', title: 'Quick add', text: 'Tap + and choose what to save: Drive, Gmail, SMS, WhatsApp, website or another document.', te: { title: 'త్వరగా చేర్చండి', text: '+ నొక్కి ఏమి సేవ్ చేయాలో ఎంచుకోండి: Drive, Gmail, SMS, WhatsApp, వెబ్‌సైట్ లేదా వేరే డాక్యుమెంట్.' } },
      { target: '[aria-label="Search saved items"]', title: 'Search', text: 'Find anything by title, tag, sender, contact or website. Type #tag to see one tag.', te: { title: 'వెతకండి', text: 'పేరు, ట్యాగ్, పంపినవారు, కాంటాక్ట్ లేదా వెబ్‌సైట్‌తో వెతకండి. ఒక ట్యాగ్ మాత్రమే చూడటానికి #tag టైప్ చేయండి.' } },
      { target: '[aria-label="Filters"]', title: 'Filters & sort', text: 'Narrow by category, source, date added, favorites, important or pinned, and change the order.', te: { title: 'ఫిల్టర్లు, క్రమం', text: 'వర్గం, మూలం, చేర్చిన తేదీ, ఫేవరెట్, ముఖ్యమైనవి లేదా పిన్ చేసినవి మాత్రమే చూడండి, క్రమం మార్చండి.' } },
      { target: '[aria-label="Sections"]', title: 'Sections', text: 'Drive, Emails, SMS, WhatsApp, Websites and Documents, plus Favorites, Important, Pinned, Recently opened and Expiring.', te: { title: 'విభాగాలు', text: 'Drive, Emails, SMS, WhatsApp, Websites, Documents, ఇంకా Favorites, Important, Pinned, ఇటీవల తెరిచినవి, గడువు ముగిసేవి.' } },
      { target: 'nx-link-card [aria-label^="More actions"]', title: 'Item actions', text: 'Tap ⋮ to favorite, mark important, pin, put on Home, share, copy, edit or delete.', te: { title: 'ఒక్కోదానితో ఏమి చేయవచ్చు', text: '⋮ నొక్కి ఫేవరెట్, ముఖ్యమైనది, పిన్ చేయండి, Home లో పెట్టండి, షేర్, కాపీ, ఎడిట్ లేదా తొలగించండి.' } },
      { target: '[aria-label="My Quick Access on Home"]', title: 'My Quick Access', text: 'Choose which items show on Home and in what order.', te: { title: 'నా Quick Access', text: 'Home లో ఏవి, ఏ క్రమంలో కనిపించాలో ఎంచుకోండి.' } },
      { target: '[aria-label="Categories"]', title: 'Categories', text: 'Add, rename or remove categories. Removing one never deletes your items.', te: { title: 'వర్గాలు', text: 'వర్గాలను చేర్చండి, పేరు మార్చండి లేదా తీసేయండి. వర్గం తీసేసినా అందులోనివి తొలగిపోవు.' } },
    ],
  },
  {
    key: 'link-form',
    match: (p) => p === '/links/new',
    steps: [
      { target: '[aria-label="What are you saving?"]', title: 'What are you saving?', text: 'The form changes to fit: a link for Drive and websites, the text for SMS and WhatsApp.', te: { title: 'ఏమి సేవ్ చేస్తున్నారు?', text: 'దానికి తగ్గట్టు ఫారం మారుతుంది: Drive, వెబ్‌సైట్లకు లింక్, SMS, WhatsApp కు టెక్స్ట్.' } },
      { target: 'button.pick', title: 'Pick, don’t type', text: 'Choose an email from your connected Gmail or an SMS Nexora already imported, and the details fill in.', te: { title: 'టైప్ చేయకండి, ఎంచుకోండి', text: 'కనెక్ట్ చేసిన Gmail నుంచి ఈమెయిల్, లేదా Nexora లో ఉన్న SMS ఎంచుకోండి. వివరాలు వాటంతట అవే నిండుతాయి.' } },
      { target: 'section.exp', title: 'Expiry reminders', text: 'For policies, licences and subscriptions: set the expiry date and when to be reminded. It also shows on the Calendar.', te: { title: 'గడువు రిమైండర్లు', text: 'పాలసీలు, లైసెన్సులు, సబ్‌స్క్రిప్షన్లకు గడువు తేదీ, ఎప్పుడు గుర్తు చేయాలో ఇవ్వండి. Calendar లో కూడా కనిపిస్తుంది.' } },
      { target: '.flags', title: 'Favorite, important, pin', text: 'Mark it now, or later from the item. "Show on Home" adds it to My Quick Access.', te: { title: 'ఫేవరెట్, ముఖ్యమైనది, పిన్', text: 'ఇప్పుడే గుర్తించండి, లేదా తర్వాత. "Show on Home" దాన్ని My Quick Access లో చేరుస్తుంది.' } },
      { title: 'Your privacy 🔒', text: 'OTPs and verification codes are never saved. Tip: share a link from Chrome, Drive or Gmail to Nexora to save it straight away.', te: { title: 'మీ ప్రైవసీ 🔒', text: 'OTPలు, వెరిఫికేషన్ కోడ్‌లు ఎప్పుడూ సేవ్ కావు. చిట్కా: Chrome, Drive లేదా Gmail నుంచి లింక్‌ను Nexora కు షేర్ చేస్తే నేరుగా సేవ్ అవుతుంది.' } },
    ],
  },
  {
    key: 'link-detail',
    match: isLinkDetail,
    steps: [
      { target: '[aria-label="Status"]', title: 'Quick switches', text: 'Favorite, Important, Pinned and On Home, one tap each.', te: { title: 'త్వరిత స్విచ్‌లు', text: 'Favorite, Important, Pinned, On Home, ఒక్కొక్కటి ఒక్క నొక్కుతో.' } },
      { target: 'nx-back-header [aria-label="Share"]', title: 'Share', text: 'Send the title and link (or the saved message) to WhatsApp or any app. Your personal notes stay private.', te: { title: 'షేర్ చేయండి', text: 'పేరు, లింక్ (లేదా సేవ్ చేసిన సందేశం) WhatsApp కు లేదా ఏ యాప్‌కైనా పంపండి. మీ సొంత నోట్స్ వెళ్లవు.' } },
      { target: 'section.exp', title: 'Renew', text: 'When you renew a policy or licence, tap "Mark as renewed" and pick the new date. The old date stays in the history.', te: { title: 'రెన్యూ చేయండి', text: 'పాలసీ లేదా లైసెన్సు రెన్యూ చేశాక "Mark as renewed" నొక్కి కొత్త తేదీ ఎంచుకోండి. పాత తేదీ హిస్టరీలో ఉంటుంది.' } },
    ],
  },
  {
    key: 'links-quick-access',
    match: (p) => p === '/links/quick-access',
    steps: [
      { title: 'My Quick Access 🏠', text: 'These items show on Home. Use the arrows to reorder, ✕ to remove, and the list below to add more.', te: { title: 'నా Quick Access 🏠', text: 'ఇవి Home లో కనిపిస్తాయి. క్రమం మార్చడానికి బాణాలు, తీసేయడానికి ✕, ఇంకా చేర్చడానికి కింది జాబితా వాడండి.' } },
      { target: '[aria-label="Share all quick links"]', title: 'Share them all', text: 'Send every quick link in one message.', te: { title: 'అన్నీ షేర్ చేయండి', text: 'అన్ని క్విక్ లింక్‌లను ఒకే సందేశంలో పంపండి.' } },
    ],
  },
  {
    key: 'banks',
    match: (p) => p === '/finance/accounts',
    steps: [
      { target: '[aria-label="Your banks"]', title: 'Your banks', text: 'Each bank with the balance available, from your bank SMS. Tap a bank to see everything in it.', te: { title: 'మీ బ్యాంకులు', text: 'మీ బ్యాంకు SMS ల నుంచి ప్రతి బ్యాంకు, అందులోని బ్యాలెన్స్. అన్నీ చూడటానికి బ్యాంకును నొక్కండి.' } },
      { target: '[aria-label="Add account"]', title: 'Add an account', text: 'Add a bank account with its last 4 digits so alerts are matched to it.', te: { title: 'ఖాతా చేర్చండి', text: 'చివరి 4 అంకెలతో బ్యాంకు ఖాతా చేర్చండి. అప్పుడు అలర్ట్‌లు దానికి జతవుతాయి.' } },
    ],
  },
  {
    key: 'bank-detail',
    match: (p) => /^\/finance\/accounts\/[^/]+$/.test(p),
    steps: [
      { target: 'main .hero', title: 'Balance', text: 'Money available in this bank, and card dues if it has credit cards.', te: { title: 'బ్యాలెన్స్', text: 'ఈ బ్యాంకులో ఉన్న డబ్బు. క్రెడిట్ కార్డులు ఉంటే వాటి బకాయిలు కూడా.' } },
      { target: 'nx-bank-share', title: 'Share account details', text: 'Add the account number, IFSC and branch once (kept on this phone only), then share them to receive money.', te: { title: 'ఖాతా వివరాలు షేర్ చేయండి', text: 'ఖాతా నంబర్, IFSC, బ్రాంచ్ ఒకసారి ఇవ్వండి (ఈ ఫోన్‌లోనే ఉంటాయి). డబ్బు తెప్పించుకోవడానికి వాటిని షేర్ చేయండి.' } },
      { target: '[aria-label="Share account number and IFSC"]', title: 'Share in one tap', text: 'Sends the account details of this bank to WhatsApp or any app.', te: { title: 'ఒక్క నొక్కుతో షేర్', text: 'ఈ బ్యాంకు ఖాతా వివరాలను WhatsApp కు లేదా ఏ యాప్‌కైనా పంపుతుంది.' } },
      { target: 'nx-flip-card', title: 'Cards', text: 'This bank’s debit and credit cards. Tap a card to flip it; CVV and PINs need your fingerprint.', te: { title: 'కార్డులు', text: 'ఈ బ్యాంకు డెబిట్, క్రెడిట్ కార్డులు. తిప్పడానికి కార్డును నొక్కండి. CVV, PIN చూడాలంటే మీ వేలిముద్ర కావాలి.' } },
      { target: '[aria-label="Month summary"]', title: 'Transactions', text: 'Money in and out on this bank’s accounts and cards, month by month.', te: { title: 'లావాదేవీలు', text: 'ఈ బ్యాంకు ఖాతాలు, కార్డుల్లోకి వచ్చిన, వెళ్లిన డబ్బు, నెలవారీగా.' } },
    ],
  },
  {
    key: 'share-app',
    match: (p) => p === '/settings/share-app',
    steps: [
      { target: '[aria-label="Version to share"]', title: 'Pick a version', text: 'The newest version is chosen. Only the latest versions can still be downloaded.', te: { title: 'వెర్షన్ ఎంచుకోండి', text: 'కొత్త వెర్షన్ ముందే ఎంచుకుని ఉంటుంది. ఇటీవలి వెర్షన్లు మాత్రమే డౌన్‌లోడ్ అవుతాయి.' } },
      { target: '#sa-text', title: 'Your message', text: 'What Nexora does, the download link and how to install. Change the words if you like.', te: { title: 'మీ సందేశం', text: 'Nexora ఏమి చేస్తుంది, డౌన్‌లోడ్ లింక్, ఎలా ఇన్‌స్టాల్ చేయాలి. కావాలంటే మాటలు మార్చుకోండి.' } },
      { target: 'button.share-main', title: 'Share', text: 'Send it on WhatsApp, SMS or email.', te: { title: 'షేర్ చేయండి', text: 'WhatsApp, SMS లేదా ఈమెయిల్‌లో పంపండి.' } },
    ],
  },
  {
    key: 'admin-share-login',
    match: (p) => p === '/admin',
    steps: [
      { target: 'section.create', title: 'New users', text: 'After you create a user (or reset a password), a card lets you share the username, password, download link and about Nexora in one message.', te: { title: 'కొత్త యూజర్లు', text: 'యూజర్‌ను చేర్చాక (లేదా పాస్‌వర్డ్ రీసెట్ చేశాక) వచ్చే కార్డు నుంచి యూజర్‌నేమ్, పాస్‌వర్డ్, డౌన్‌లోడ్ లింక్, Nexora గురించి ఒకే సందేశంలో పంపవచ్చు.' } },
      { target: 'button.share-login', title: 'Share login', text: 'Users still on the default password have this button, to send their sign-in details again.', te: { title: 'లాగిన్ షేర్ చేయండి', text: 'ఇంకా మొదటి పాస్‌వర్డే వాడుతున్న యూజర్ల దగ్గర ఈ బటన్ ఉంటుంది. సైన్ ఇన్ వివరాలు మళ్లీ పంపడానికి వాడండి.' } },
    ],
  },
  {
    key: 'notes',
    match: (p) => p === '/notes',
    steps: [
      { title: 'Your notes 📝', text: 'Write notes with checklists, colours, files and reminders. They are private to your account and work offline too.', te: { title: 'మీ నోట్స్ 📝', text: 'చెక్‌లిస్ట్‌లు, రంగులు, ఫైళ్లు, రిమైండర్లతో నోట్స్ రాసుకోండి. ఇవి మీ ఖాతాకు మాత్రమే, ఇంటర్నెట్ లేకున్నా పనిచేస్తాయి.' } },
      { target: '[aria-label="New note"]', title: 'New note', text: 'Tap + to write a note. It saves by itself as you type.', te: { title: 'కొత్త నోట్', text: 'నోట్ రాయడానికి + నొక్కండి. టైప్ చేస్తుంటే దానంతట అదే సేవ్ అవుతుంది.' } },
      { target: '[aria-label="New voice note"]', title: 'Voice note', text: 'Tap the mic and just speak: your words are typed into a new note.', te: { title: 'వాయిస్ నోట్', text: 'మైక్ నొక్కి మాట్లాడండి: మీ మాటలు కొత్త నోట్‌లో టైప్ అవుతాయి.' } },
      { target: '[aria-label="Search notes"]', title: 'Search & sort', text: 'Find a note by its title, text or #tag. Sort by recently updated, date created or title.', te: { title: 'వెతకండి, క్రమం మార్చండి', text: 'పేరు, టెక్స్ట్ లేదా #tag తో నోట్ వెతకండి. ఇటీవల మార్చినవి, చేసిన తేదీ లేదా పేరు క్రమంలో చూడండి.' } },
      { target: '[aria-label="Note lists"]', title: 'Lists', text: 'Switch between All, Pinned, Favorites, Archived and Trash. Notes in Trash are deleted after 30 days.', te: { title: 'జాబితాలు', text: 'All, Pinned, Favorites, Archived, Trash మధ్య మారండి. Trash లోని నోట్స్ 30 రోజుల తర్వాత తొలగిపోతాయి.' } },
      { target: '[aria-label="Quick filters"]', title: 'Quick filters', text: 'Tap a folder, category, tag or colour to show only those notes.', te: { title: 'త్వరిత ఫిల్టర్లు', text: 'ఫోల్డర్, వర్గం, ట్యాగ్ లేదా రంగు నొక్కితే ఆ నోట్స్ మాత్రమే కనిపిస్తాయి.' } },
      { target: 'nx-note-card [aria-label^="Actions for"]', title: 'Note actions', text: 'Tap ⋮ to pin, favorite, archive, colour, share, set a reminder, move to a folder or delete.', te: { title: 'నోట్‌తో ఏమి చేయవచ్చు', text: '⋮ నొక్కి పిన్, ఫేవరెట్, ఆర్కైవ్, రంగు, షేర్, రిమైండర్ చేయండి, ఫోల్డర్‌కు మార్చండి లేదా తొలగించండి.' } },
      { target: '[aria-label="Folders, categories and tags"]', title: 'Organize', text: 'Create, rename or delete folders and categories, and tidy up your tags.', te: { title: 'సర్దుకోండి', text: 'ఫోల్డర్లు, వర్గాలు చేర్చండి, పేరు మార్చండి లేదా తొలగించండి. ట్యాగ్‌లను కూడా సర్దుకోండి.' } },
      { target: '[aria-label="Note reminders"]', title: 'Reminders', text: 'See every note with a reminder, and change or clear them.', te: { title: 'రిమైండర్లు', text: 'రిమైండర్ ఉన్న అన్ని నోట్స్ చూడండి, వాటిని మార్చండి లేదా తీసేయండి.' } },
    ],
  },
  {
    key: 'note-editor',
    match: (p) => p === '/notes/new' || /^\/notes\/[^/]+\/edit$/.test(p),
    steps: [
      { target: '[aria-label="Dictate by voice"]', title: 'Type by voice 🎤', text: 'Tap the mic and speak. Say "comma", "full stop" or "new line" for punctuation, and "checklist" or "bullet list" to start a list. Tap Stop or pause to finish.', te: { title: 'మాటలతో టైప్ చేయండి 🎤', text: 'మైక్ నొక్కి మాట్లాడండి. విరామ చిహ్నాలకు "comma", "full stop" లేదా "new line" అనండి. జాబితా కోసం "checklist" లేదా "bullet list" అనండి. ఆపడానికి Stop నొక్కండి లేదా మాట్లాడటం ఆపండి.' } },
      { target: '[aria-label="Formatting"]', title: 'Formatting', text: 'Bold, headings, bullet and numbered lists, checklists, alignment, text colour, highlight and links. Scroll the bar sideways for more.', te: { title: 'ఫార్మాటింగ్', text: 'బోల్డ్, హెడ్డింగ్‌లు, జాబితాలు, చెక్‌లిస్ట్‌లు, అమరిక, అక్షరాల రంగు, హైలైట్, లింక్‌లు. ఇంకా చూడటానికి బార్‌ను పక్కకు జరపండి.' } },
      { target: '[aria-label="Save now"]', title: 'Autosave', text: 'Your note saves a second after you stop typing. The status shows Saving… then Saved. Tap ✓ to save straight away.', te: { title: 'ఆటో సేవ్', text: 'టైప్ చేయడం ఆపిన ఒక సెకనులో నోట్ సేవ్ అవుతుంది. ముందు Saving…, తర్వాత Saved కనిపిస్తుంది. వెంటనే సేవ్ చేయడానికి ✓ నొక్కండి.' } },
      { target: 'details.more', title: 'More options', text: 'Pick a colour, folder, category and tags, or set a reminder for this note.', te: { title: 'మరిన్ని ఎంపికలు', text: 'రంగు, ఫోల్డర్, వర్గం, ట్యాగ్‌లు ఎంచుకోండి, లేదా ఈ నోట్‌కు రిమైండర్ పెట్టండి.' } },
      { target: 'section.files', title: 'Attachments', text: 'Add photos or PDFs. They are stored privately in your account.', te: { title: 'అటాచ్‌మెంట్లు', text: 'ఫోటోలు లేదా PDFలు చేర్చండి. అవి మీ ఖాతాలో ప్రైవేట్‌గా ఉంటాయి.' } },
    ],
  },
  {
    key: 'assistant',
    match: (p) => p === '/assistant',
    steps: [
      { target: '.starters', title: 'Try a question', text: 'Tap a ready question, or type your own: any payee, category or period.', te: { title: 'ఒక ప్రశ్న అడిగి చూడండి', text: 'సిద్ధంగా ఉన్న ప్రశ్న నొక్కండి, లేదా మీదే టైప్ చేయండి: ఏ వ్యక్తి, వర్గం లేదా కాలం గురించైనా.' } },
      { target: '.composer', title: 'Ask here', text: 'Password questions are answered on this phone only and need your fingerprint to show.', te: { title: 'ఇక్కడ అడగండి', text: 'పాస్‌వర్డ్ ప్రశ్నలకు సమాధానం ఈ ఫోన్‌లోనే వస్తుంది. చూపించడానికి మీ వేలిముద్ర కావాలి.' } },
    ],
  },
  {
    key: 'passwords',
    match: (p) => p === '/settings/passwords',
    steps: [
      { title: 'Password vault 🔒', text: 'Logins are encrypted on this phone, never uploaded, and need your fingerprint to view.', te: { title: 'పాస్‌వర్డ్ వాల్ట్ 🔒', text: 'లాగిన్ వివరాలు ఈ ఫోన్‌లో ఎన్‌క్రిప్ట్ అయి ఉంటాయి, ఎక్కడికీ అప్‌లోడ్ కావు. చూడటానికి మీ వేలిముద్ర కావాలి.' } },
      { target: '[aria-label="Add password"]', title: 'Add', text: 'Save one login at a time.', te: { title: 'చేర్చండి', text: 'ఒక్కో లాగిన్‌ను విడిగా సేవ్ చేయండి.' } },
      { target: '[aria-label="Import passwords"]', title: 'Import a list', text: 'Paste many logins at once, copied from a sheet or notes.', te: { title: 'జాబితా ఇంపోర్ట్ చేయండి', text: 'షీట్ లేదా నోట్స్ నుంచి కాపీ చేసిన చాలా లాగిన్‌లను ఒకేసారి పేస్ట్ చేయండి.' } },
      { target: '[aria-label="Backup and restore"]', title: 'Backup', text: 'Save an encrypted backup file so a lost phone or reinstall never loses them.', te: { title: 'బ్యాకప్', text: 'ఎన్‌క్రిప్ట్ చేసిన బ్యాకప్ ఫైల్ సేవ్ చేసుకోండి. ఫోన్ పోయినా, యాప్ మళ్లీ ఇన్‌స్టాల్ చేసినా అవి పోవు.' } },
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
