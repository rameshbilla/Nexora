/** Emoji and colour for a savings goal, picked from its name ("New car" → 🚗). Pure. */
export interface GoalLook {
  emoji: string;
  color: string;
}

const RULES: ReadonlyArray<[RegExp, string, string]> = [
  [/\b(car|bike|scooter|vehicle|activa|bullet)\b/i, '🚗', '#6366f1'],
  [/\b(house|home|flat|apartment|plot|land|property|villa)\b/i, '🏡', '#ec4899'],
  [/\b(travel|trip|tour|vacation|holiday|goa|europe|flight|abroad|world)\b/i, '✈️', '#0ea5e9'],
  [/\b(emergency|rainy|safety|backup|fund)\b/i, '🐷', '#22c55e'],
  [/\b(wedding|marriage|engagement)\b/i, '💍', '#f43f5e'],
  [/\b(education|college|school|study|course|fees|degree|mba)\b/i, '🎓', '#8b5cf6'],
  [/\b(phone|iphone|mobile|laptop|macbook|gadget|tv|camera)\b/i, '📱', '#14b8a6'],
  [/\b(baby|child|kid|son|daughter)\b/i, '👶', '#f59e0b'],
  [/\b(gold|jewel|jewellery|jewelry)\b/i, '🪙', '#eab308'],
  [/\b(retire|retirement|pension)\b/i, '🌴', '#10b981'],
  [/\b(health|medical|hospital|surgery)\b/i, '🩺', '#ef4444'],
  [/\b(business|shop|startup)\b/i, '💼', '#64748b'],
  [/\b(gift|festival|diwali|birthday)\b/i, '🎁', '#d946ef'],
];

export function goalLook(name: string): GoalLook {
  for (const [re, emoji, color] of RULES) if (re.test(name)) return { emoji, color };
  return { emoji: '🎯', color: '#7c3aed' };
}
