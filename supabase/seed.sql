-- Reference data (all environments). No user data here.

insert into public.message_categories (slug, label, icon, sort_order) values
  ('important', 'Important', 'mail-outline', 1),
  ('otp', 'OTP', 'lock-closed-outline', 2),
  ('banking', 'Banking', 'business-outline', 3),
  ('transactions', 'Transactions', 'swap-horizontal-outline', 4),
  ('income', 'Income', 'arrow-down-circle-outline', 5),
  ('expenses', 'Expenses', 'arrow-up-circle-outline', 6),
  ('bills', 'Bills', 'document-text-outline', 7),
  ('refunds', 'Refunds', 'return-down-back-outline', 8),
  ('insurance', 'Insurance', 'shield-checkmark-outline', 9),
  ('loans', 'Loans', 'home-outline', 10),
  ('subscriptions', 'Subscriptions', 'repeat-outline', 11),
  ('shopping', 'Shopping', 'cart-outline', 12),
  ('personal', 'Personal', 'person-outline', 13),
  ('spam', 'Spam', 'warning-outline', 14),
  ('uncategorized', 'Uncategorized', 'help-circle-outline', 15)
on conflict (slug) do nothing;

insert into public.transaction_categories (user_id, name, kind, icon, color) values
  (null, 'Salary', 'income', 'cash-outline', 'green'),
  (null, 'Refunds', 'income', 'return-down-back-outline', 'green'),
  (null, 'Other income', 'income', 'trending-up-outline', 'green'),
  (null, 'Shopping', 'expense', 'bag-handle-outline', 'red'),
  (null, 'Food & Dining', 'expense', 'restaurant-outline', 'orange'),
  (null, 'Utilities', 'expense', 'flash-outline', 'blue'),
  (null, 'Travel', 'expense', 'car-outline', 'teal'),
  (null, 'EMI & Loans', 'expense', 'home-outline', 'amber'),
  (null, 'Insurance', 'expense', 'shield-checkmark-outline', 'violet'),
  (null, 'Health', 'expense', 'heart-outline', 'red'),
  (null, 'Education', 'expense', 'school-outline', 'green'),
  (null, 'Subscriptions', 'expense', 'repeat-outline', 'violet'),
  (null, 'Rent', 'expense', 'home-outline', 'teal'),
  (null, 'Family', 'expense', 'people-outline', 'violet'),
  (null, 'Transfers', 'transfer', 'swap-horizontal-outline', 'violet')
on conflict do nothing;

-- Claude task configuration. Model is a server-side setting so it can change without an app release.
insert into public.ai_task_config (task, model, effort, max_tokens, auto_accept_threshold, daily_free_limit) values
  ('classify-message',    'claude-opus-5-5', 'low',    1024, 0.85, 300),
  ('extract-transaction', 'claude-opus-5-5', 'medium', 2048, 0.90, 50),
  ('extract-bill',        'claude-opus-5-5', 'medium', 2048, 0.90, 50),
  ('extract-policy',      'claude-opus-5-5', 'medium', 4096, 1.01, 10), -- > 1.0: always reviewed
  ('detect-subscription', 'claude-opus-5-5', 'low',    1024, 0.85, 50),
  ('financial-assistant', 'claude-opus-5-5', 'medium', 4096, 1.01, 60) -- 2 calls per question → 30 questions/day
on conflict (task) do nothing;
