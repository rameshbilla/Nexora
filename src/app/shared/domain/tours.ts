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
  te?: { title: string; text: string };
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
