import { minutes, money, points, roleLabel } from '../../lib/format';
import type { FeatureKey, Member } from '../../lib/types';
import { TRACKED_LESSONS } from '../help/learn/catalog';
import { FEATURE_INFO } from './featureList';
import { giftWord } from '../money/giftMeta';

export interface AuditEntry { id: number; actor: string | null; action: string; details: Record<string, unknown>; created_at: string }
export interface AuditText { emoji: string; text: string; known: boolean }

export const SETTING_LABEL: Record<string, string> = {
  name: 'name',
  currency: 'currency',
  timezone: 'time zone',
  interest_pct_month: 'interest',
  saver_bonus_points: 'saver bonus',
  no_savings_penalty_points: 'no-savings penalty',
  late_grace_minutes: 'late grace time',
  challenge_points_cap: 'challenge points cap',
  grandparents_see_money: 'grandparents and other family see money',
  managers_add_adults: 'who can add adults',
  emergency_visibility: 'emergency card visibility',
  catchup_days: 'catch-up days',
  default_evidence: 'default proof',
  features: 'features',
  spend_currency: 'kids’ spending currency',
  lesson_reward_cents: 'Money school reward',
  bible_reward_cents: 'Bible time surprise',
  lesson_plan: 'Money school lesson plan',
};

const MEMBER_FIELD: Record<string, string> = {
  display_name: 'name',
  avatar: 'avatar',
  photo_path: 'photo',
  theme: 'look',
  profile: 'emergency card',
  allowance_cents: 'pocket money',
  allowance_period: 'pocket money schedule',
  allowance_day: 'pocket money schedule',
};

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
/** Ledger kinds in words for the activity log ("Undid a consequence for Mia"). */
const KIND_WORD: Record<string, string> = {
  fine: 'consequence', bonus: 'reward', task_penalty: 'missed-task consequence', task_reward: 'task reward', payout: 'pay-out',
  loan_repayment: 'loan repayment',
};
/** The "≈ €13.13" part of a pay-out note ("≈ €13.13 at €1 = R 18.66 (ECB, 20 Nov 2026)"), if any. */
const approxOf = (note: unknown) => str(note)?.match(/^≈\s*(.+?)\s+at\s/)?.[1];
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const list = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** Turns an audit_log row into a short human sentence. Unknown actions fall back to the raw action string. */
export function describeAudit(e: AuditEntry, byId: Record<string, Member>, currency: string): AuditText {
  const d = e.details ?? {};
  const who = (idKey = 'member', nameKey = 'name') => {
    const id = str(d[idKey]);
    return (id && byId[id]?.display_name) || str(d[nameKey]) || 'someone who left';
  };
  const title = str(d.title) ? `“${str(d.title)}”` : 'a task';
  const need = () => (str(d.item) ? `“${str(d.item)}”` : 'something');
  const amounts = () => {
    const parts: string[] = [];
    if (num(d.cents)) parts.push(money(Math.abs(num(d.cents)), currency));
    if (num(d.minutes)) parts.push(minutes(Math.abs(num(d.minutes))));
    if (num(d.points)) parts.push(points(Math.abs(num(d.points))));
    return parts.length ? ` (${list(parts)})` : '';
  };
  const k = (emoji: string, text: string): AuditText => ({ emoji, text, known: true });
  const loanAmt = (key = 'amount') => money(Math.abs(num(d[key])), currency, { whole: true });
  const proud = () => (str(d.what) ? `“${str(d.what)}”` : 'something good');
  const note = () => (str(d.note) ? ` — ${str(d.note)}` : '');
  const lesson = () => {
    const t = TRACKED_LESSONS.find((l) => l.id === str(d.lesson))?.title;
    return t ? `“${t}”` : 'a lesson';
  };

  switch (e.action) {
    case 'family.create': return k('🏠', `Started the family${str(d.name) ? ` “${str(d.name)}”` : ''}`);
    case 'family.update': {
      const settings = d.settings && typeof d.settings === 'object' ? (d.settings as Record<string, unknown>) : {};
      const feats = settings.features && typeof settings.features === 'object' ? (settings.features as Record<string, unknown>) : null;
      const keys = Object.keys(d).flatMap((key) =>
        key === 'settings' ? Object.keys(settings).filter((x) => !(x === 'features' && feats)) : [key]);
      const parts: string[] = [];
      if (keys.length) parts.push(`Changed the family ${list(keys.map((x) => SETTING_LABEL[x] ?? x))}`);
      if (feats) {
        const named = (want: boolean) => Object.keys(feats).filter((x) => feats[x] === want)
          .map((x) => FEATURE_INFO[x as FeatureKey]?.label ?? x);
        const on = named(true);
        const off = named(false);
        if (on.length) parts.push(`${parts.length ? 'switched' : 'Switched'} on ${list(on)}`);
        if (off.length) parts.push(`${parts.length ? 'switched' : 'Switched'} off ${list(off)}`);
      }
      return k('⚙️', parts.length ? parts.join('; ') : 'Changed family settings');
    }
    case 'invite.create': return k('🔗', `Made a join code for ${who()}`);
    case 'invite.redeem': return k('📲', `${who()} joined on a device`);
    case 'member.add': return k('➕', `Added ${who()}${str(d.role) ? ` as ${roleLabel(str(d.role)).toLowerCase()}` : ''}`);
    case 'member.update': {
      const fields = Array.isArray(d.fields)
        ? [...new Set((d.fields as unknown[]).map((f) => MEMBER_FIELD[String(f)] ?? String(f)))]
        : [];
      return k('✏️', `Changed ${who()}’s ${fields.length ? list(fields) : 'details'}`);
    }
    case 'member.role': return k('🔁', `Made ${who()} ${roleLabel(str(d.role)).toLowerCase() || 'a new role'}`);
    case 'member.remove': return k('👋', `Removed ${who()} from the family`);
    case 'login.set_password': return k('🔑', `Set a sign-in password for ${who()}`);
    case 'login.clear_password': return k('🔑', `Removed ${who()}’s password`);
    case 'login.password': return k('🔑', 'Changed their own password');
    case 'login.remove': return k('📵', `Signed ${who()} out on a device`);
    case 'task.create': return k('📝', `Made a new task ${title}`);
    case 'task.update': return k('📝', 'Changed a task');
    case 'task.archive': return k('🗄️', `Stopped the task ${title}`);
    case 'task.submit': return k('✋', `Handed in ${title}`);
    case 'task.approve': return k('✅', `Approved ${title}${str(d.assignee) ? ` for ${who('assignee')}` : ''}`);
    case 'task.reject': return k('↩️', `Sent back ${title}${str(d.assignee) ? ` to ${who('assignee')}` : ''}`);
    case 'task.excuse': return k('🙏', `Excused ${title}`);
    case 'spot.bonus': return k('⭐', `Spotted: gave ${who()} a reward${amounts()}`);
    case 'spot.fine': return k('⚠️', `Spotted: gave ${who()} a consequence${amounts()}`);
    case 'spot.gift': return k('🎁', `Sent ${who()} a gift${amounts()}`);
    case 'tx.reverse': return k('↩️', `Undid a ${KIND_WORD[str(d.kind) ?? ''] ?? str(d.kind) ?? 'transaction'} for ${who()}${str(d.reason) ? ` — ${str(d.reason)}` : ''}`);
    case 'money.transfer':
      return k('🐷', `Moved ${money(num(d.amount), currency)} to ${str(d.to) === 'spending' ? 'wallet' : 'savings'} for ${who()}`);
    case 'payout.record': {
      const approx = approxOf(d.note);
      return k('🏦', `Paid ${money(num(d.amount), currency, { whole: true })} out to ${who()}’s bank${approx ? ` (≈ ${approx})` : ''}`);
    }
    case 'bank.set': return k('🏦', `Updated ${who()}’s real bank balance${str(d.label) ? ` (${str(d.label)})` : ''}`);
    case 'loan.request': return k('🤝', `${who()} asked to borrow ${loanAmt()}${str(d.purpose) ? ` for ${str(d.purpose)}` : ''}`);
    case 'loan.record': return k('🤝', `Recorded a loan of ${loanAmt()} to ${who()}${str(d.purpose) ? ` for ${str(d.purpose)}` : ''}`);
    case 'loan.approve': return k('✅', `Said yes to ${who()}’s loan of ${loanAmt()}`);
    case 'loan.offer': return k('🤝', `Offered ${who()} a loan of ${loanAmt()}${num(d.fee) ? ` with a ${loanAmt('fee')} fee` : ''}`);
    case 'loan.accept': return k('✅', `${who()} accepted the loan offer of ${loanAmt()}`);
    case 'loan.decline': return d.offer
      ? k('❌', `${who()} said no to the loan offer of ${loanAmt()}`)
      : k('❌', `Said no to ${who()}’s loan of ${loanAmt()}`);
    case 'loan.repay': return k('🤝', `Paid back ${loanAmt()} of ${who()}’s loan`);
    case 'loan.forgive': return k('💛', `Forgave the last ${loanAmt()} of ${who()}’s loan`);
    case 'loan.cancel': return k('🚫', `Cancelled a loan request of ${loanAmt()} for ${who()}`);
    case 'loan.undo': return k('↩️', `Undid a loan repayment of ${loanAmt()} for ${who()}`);
    case 'initiative.submit': return k('⭐', `Shared a proud moment: ${proud()}`);
    case 'initiative.reward': {
      const parts: string[] = [];
      if (num(d.cents)) parts.push(money(Math.abs(num(d.cents)), currency, { whole: true }));
      if (num(d.minutes)) parts.push(minutes(Math.abs(num(d.minutes))));
      if (num(d.points)) parts.push(points(Math.abs(num(d.points))));
      return k('⭐', `${who()}: proud moment ${proud()} → reward ${list(parts) || 'given'}${note()}`);
    }
    case 'initiative.thanks': return k('💛', `${who()}: proud moment ${proud()} → thanks 💛${note()}`);
    case 'initiative.talk': return k('💬', `${who()}: proud moment ${proud()} → let’s talk 💬${note()}`);
    case 'initiative.cancel': return k('🚫', `Took back a proud moment: ${proud()}`);
    case 'gift.give': {
      const amt = num(d.cents) ? ` of ${money(num(d.cents), currency, { whole: true })}` : '';
      return k('🎁', `Gave ${who('to')} ${giftWord(d.kind)}${amt}${str(d.open_on) ? ` to open on ${str(d.open_on)}` : ''}`);
    }
    case 'gift.unwrap': return k('🎁', `Unwrapped ${giftWord(d.kind)} from ${who('from')}`);
    case 'gift.thank': return k('🙏', `Said thank you to ${who('to')}${str(d.thanks) ? `: “${str(d.thanks)}”` : ''}`);
    case 'gift.use': return k('🎟️', `Used the voucher${str(d.title) ? ` “${str(d.title)}”` : ''} from ${who('from')}`);
    case 'gift.cancel': return k('↩️', `Took back ${giftWord(d.kind)} for ${who('to')}`);
    case 'bank.delete': return k('🏦', `Deleted a real bank balance of ${who()}${str(d.label) ? ` (${str(d.label)})` : ''}`);
    case 'lesson.finish': {
      const got: string[] = [];
      if (num(d.money)) got.push(money(num(d.money), currency, { sign: true, whole: true }));
      if (num(d.points)) got.push(points(num(d.points), { sign: true }));
      return k('🎓', `Finished the Money school lesson ${lesson()}${got.length ? ` (${got.join(', ')})` : ''}`);
    }
    case 'lesson.reward_past': {
      const n = num(d.rewarded);
      return k('🎓', `Gave ${str(d.member) ? `${who()} ` : ''}the Money school reward for ${n} earlier lesson${n === 1 ? '' : 's'}`
        + ` (${money(num(d.total_cents), currency, { whole: true })})`);
    }
    case 'request.create': return k('🙋', 'Made a request');
    case 'request.approve': return k('✅', `Said yes to ${who()}’s request`);
    case 'request.decline': return k('❌', `Said no to ${who()}’s request`);
    case 'request.cancel': return k('🚫', 'Cancelled a request');
    case 'goal.create': return k('🎯', `Set a goal ${title} for ${who()}`);
    case 'goal.update': return k('🎯', `Changed the goal ${title}`);
    case 'goal.archive': return k('🎯', `Closed the goal ${title}`);
    case 'target.create': return k('🏁', `Set a target ${title} for ${who()}`);
    case 'target.update': return k('🏁', `Changed the target ${title}`);
    case 'target.archive': return k('🏁', `Closed the target ${title}`);
    case 'event.create': return k('📅', `Added ${str(d.title) ? `“${str(d.title)}”` : 'an event'} to the calendar`);
    case 'event.update': return k('📅', `Changed ${str(d.title) ? `“${str(d.title)}”` : 'an event'} in the calendar`);
    case 'event.delete': return k('📅', `Deleted ${str(d.title) ? `“${str(d.title)}”` : 'an event'} from the calendar`);
    case 'device.create': return k('📱', `Added the device “${str(d.name) ?? '?'}”`);
    case 'device.update': return k('📱', `Changed the device “${str(d.name) ?? '?'}”`);
    case 'device.delete': return k('📱', `Deleted the device “${str(d.name) ?? '?'}”`);
    case 'need.add': return k('🛍️', `Added ${need()} for ${who()}${str(d.occasion) ? ` (${str(d.occasion)})` : ''}`);
    case 'need.update': return k('✏️', `Changed ${need()} for ${who()}`);
    case 'need.claim': return k('🙋', `Will get ${need()} for ${who()}`);
    case 'need.release': return k('↪️', `Is no longer getting ${need()} for ${who()}`);
    case 'need.done': return k('✅', `Bought ${need()} for ${who()}`);
    case 'need.reopen': return k('↩️', `Reopened ${need()} for ${who()}`);
    case 'need.cancel': return k('🗑️', `Cancelled ${need()} for ${who()}`);
    default: return { emoji: '•', text: e.action, known: false };
  }
}
