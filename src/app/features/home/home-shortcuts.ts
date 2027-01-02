/** Shortcut icons on the Home screen. `id` is what the user's saved layout refers to. */
export interface HomeShortcut {
  id: string;
  link: string;
  icon: string;
  color: string;
  label: string;
  hint: string;
}

export const HOME_SHORTCUTS: readonly HomeShortcut[] = [
  { id: 'tasks', link: '/tasks', icon: 'checkbox-outline', color: 'green', label: 'Tasks', hint: 'Today’s to-dos, repeats and reminders' },
  { id: 'money', link: '/money', icon: 'wallet-outline', color: 'blue', label: 'Daily Money', hint: 'Income, expenses and transfers' },
  { id: 'bills', link: '/bills', icon: 'receipt-outline', color: 'orange', label: 'Bills', hint: 'Bills, payments, milk and reminders' },
  { id: 'chits', link: '/chits', icon: 'people-outline', color: 'violet', label: 'Chits', hint: 'Chit funds and instalments' },
  { id: 'lending', link: '/lending', icon: 'cash-outline', color: 'green', label: 'Lending', hint: 'Money lent and borrowed, with interest' },
  { id: 'bank_interest', link: '/bank-interest', icon: 'business-outline', color: 'teal', label: 'Bank Interest', hint: 'Daily interest on savings, FD and RD' },
  { id: 'overview', link: '/money/overview', icon: 'pie-chart-outline', color: 'amber', label: 'Overview', hint: 'All finance in one view' },
  { id: 'analytics', link: '/analytics', icon: 'pie-chart-outline', color: 'violet', label: 'Analytics', hint: 'Spending by category and month' },
  { id: 'calculator', link: '/calculator', icon: 'calculator-outline', color: 'orange', label: 'Calculator', hint: 'Basic, EMI, SIP, FD / RD and GST' },
  { id: 'rentals', link: '/rentals', icon: 'home-outline', color: 'teal', label: 'Rentals', hint: 'Properties, tenants and rent' },
  { id: 'medicines', link: '/medicines', icon: 'medkit-outline', color: 'red', label: 'Medicines', hint: 'Medicine records, cabinet and expiry alerts' },
  { id: 'goals', link: '/goals', icon: 'flag-outline', color: 'blue', label: 'Goals', hint: 'Save for a car, a house, a trip' },
  { id: 'reports', link: '/reports', icon: 'bar-chart-outline', color: 'teal', label: 'Reports', hint: 'Every summary and report in one place' },
  { id: 'report', link: '/finance/report', icon: 'document-text-outline', color: 'orange', label: 'Report', hint: 'Where your money went this month' },
  { id: 'net_worth', link: '/finance/net-worth', icon: 'trending-up-outline', color: 'violet', label: 'Net worth', hint: 'Own − owe' },
  { id: 'vault', link: '/vault', icon: 'document-lock-outline', color: 'blue', label: 'Vault', hint: 'IDs, certificates, RC' },
  { id: 'documents', link: '/documents', icon: 'folder-open-outline', color: 'teal', label: 'Documents', hint: 'Uploaded files' },
  { id: 'warranties', link: '/warranties', icon: 'shield-half-outline', color: 'green', label: 'Warranties', hint: 'Cover and claims' },
  { id: 'passwords', link: '/settings/passwords', icon: 'key-outline', color: 'amber', label: 'Passwords', hint: 'Saved logins' },
  { id: 'notes', link: '/notes', icon: 'create-outline', color: 'red', label: 'Notes', hint: 'Lists, ideas, reminders' },
  { id: 'smart_links', link: '/links', icon: 'bookmarks-outline', color: 'violet', label: 'Smart Links', hint: 'Drive files, emails, messages, websites' },
];
