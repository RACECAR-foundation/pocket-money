// Friendly errors for gifts 🎁.
import { toAppError } from '../../lib/errors';
import { moneyError } from './moneyUtils';

export function giftError(e: unknown): string {
  const a = toAppError(e);
  if (a.code === 'insufficient') return 'You don’t have that much spending money. Pick a smaller amount, or give something else.';
  if (a.code === 'wrong_status' && a.detail === 'too_early') return 'Not yet! This gift stays wrapped until its day.';
  if (a.code === 'wrong_status') return 'This gift was already unwrapped or taken back.';
  if (a.code === 'invalid' && a.detail === 'too_many_today') return 'That’s 20 gifts today! Give the next one tomorrow.';
  if (a.code === 'invalid' && a.detail === 'money_adults') return 'Money between grown-ups isn’t kept in the app. Give a voucher instead.';
  if (a.code === 'invalid' && a.detail === 'photo_path') return 'The picture didn’t work. Try another one.';
  if (a.code === 'invalid' && a.detail === 'open_on') return 'Pick an opening day within the next year.';
  if (a.code === 'invalid' && a.detail === 'thanks') return 'Write a few words of thanks (up to 300 letters).';
  return moneyError(e);
}
