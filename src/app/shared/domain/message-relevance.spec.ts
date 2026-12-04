import { MessageCategorySlug } from '../models/domain';
import { isMoneyMessage } from './message-relevance';

const msg = (snippet: string, category: MessageCategorySlug = 'uncategorized', category_source: 'rule' | 'ai' | 'user' = 'rule') => ({ subject: '', snippet, category, category_source });

// Made-up messages.
describe('isMoneyMessage', () => {
  it('keeps transactions, due reminders, account updates and OTPs', () => {
    expect(isMoneyMessage(msg('Rs.500 debited from A/c XX1234 on 02-12-26', 'banking'))).toBe(true);
    expect(isMoneyMessage(msg('Your electricity bill of Rs 1,240 is due on 10-Dec'))).toBe(true);
    expect(isMoneyMessage(msg('Your LIC policy premium is due. Pay before 15 Dec to avoid lapse'))).toBe(true);
    expect(isMoneyMessage(msg('123456 is your OTP', 'otp'))).toBe(true);
  });

  it('drops promotions, spam and chatter', () => {
    expect(isMoneyMessage(msg('Congratulations! You are pre-approved for a personal loan up to Rs 5 lakh. Apply now', 'banking'))).toBe(false);
    expect(isMoneyMessage(msg('Flat 50% off on shoes. Shop now!', 'shopping'))).toBe(false);
    expect(isMoneyMessage(msg('Hi, are we meeting today?', 'personal'))).toBe(false);
    expect(isMoneyMessage(msg('You won a lottery', 'spam'))).toBe(false);
  });

  it('respects a category the user chose', () => {
    expect(isMoneyMessage(msg('Flat 50% off', 'important', 'user'))).toBe(true);
  });
});
