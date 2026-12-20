// Words and emoji for gifts 🎁 (Gifts page, give-a-gift form, activity log).
import type { GiftKind, GiftOccasion } from '../../lib/types';

export const GIFT_KINDS: Record<GiftKind, { emoji: string; label: string; a: string; hint: string }> = {
  picture: { emoji: '🖼️', label: 'Picture', a: 'a picture', hint: 'A drawing or a photo' },
  verse: { emoji: '📖', label: 'Bible verse', a: 'a Bible verse', hint: 'A verse to encourage them' },
  story: { emoji: '📚', label: 'Story', a: 'a story', hint: 'Write them a story' },
  poem: { emoji: '✍️', label: 'Poem', a: 'a poem', hint: 'A few lines from the heart' },
  message: { emoji: '💌', label: 'Message', a: 'a message', hint: 'Tell them why they matter' },
  money: { emoji: '💰', label: 'Money', a: 'money', hint: 'From your own money' },
  voucher: { emoji: '🎟️', label: 'Voucher', a: 'a voucher', hint: 'A promise, or a real voucher' },
};
export const GIFT_KIND_ORDER: GiftKind[] = ['picture', 'message', 'verse', 'poem', 'story', 'voucher', 'money'];

export const OCCASIONS: Record<GiftOccasion, { emoji: string; label: string }> = {
  christmas: { emoji: '🎄', label: 'Christmas' },
  birthday: { emoji: '🎂', label: 'Birthday' },
  easter: { emoji: '✝️', label: 'Easter' },
  thank_you: { emoji: '🙏', label: 'Thank you' },
  just_because: { emoji: '💛', label: 'Just because' },
  other: { emoji: '🎉', label: 'Something special' },
};
export const OCCASION_ORDER: GiftOccasion[] = ['christmas', 'birthday', 'easter', 'thank_you', 'just_because', 'other'];

/** "a poem" for a known kind, else "a gift". */
export const giftWord = (kind: unknown) => (typeof kind === 'string' && kind in GIFT_KINDS ? GIFT_KINDS[kind as GiftKind].a : 'a gift');

/** Vouchers that a kid (or anyone) can promise without spending money. */
export const VOUCHER_IDEAS = [
  'Breakfast in bed', 'I’ll tidy your room', 'A big hug, any time', 'A board game of your choice', 'I’ll do the dishes',
  'A walk together',
];
