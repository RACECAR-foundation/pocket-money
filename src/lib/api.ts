// Typed wrappers over the SQL RPCs. UI code calls ONLY these (never backend.rpc directly).
// Each function maps 1:1 to a public SQL function in supabase/migrations (param names prefixed p_).
import { backend } from './backend';
import type {
  AppState, AskEntry, Balances, BankBalance, BibleOpened, BibleOpensSummary, Device, DeviceInput, EventInput, EventOccurrence, Family,
  FinishLessonResult, Gift, GiftInput, GiftList, Goal, Initiative,
  InitiativeDecision, Invite,
  InvitePreview, LessonDone, LessonRewardsDue, LoginDevice, Loan, LoanRequestInput, MoneyRequest, Need, PayoutResult, PayoutRow, Pot, RequestKind, Role,
  SpotInput, Target, TargetInput,
  Task, TaskInput,
  TaskInstance, TickResult, Transaction, Wallet,
} from './types';

const rpc = <T>(fn: string, args: Record<string, unknown> = {}) => backend().rpc<T>(fn, args);
type Ok = { ok: boolean };

export const api = {
  // ---- family & state ----
  createFamily: (familyName: string, myName: string, avatar: string, timezone: string, currency: string) =>
    rpc<{ family_id: string; member_id: string }>('create_family',
      { p_family_name: familyName, p_my_name: myName, p_avatar: avatar, p_timezone: timezone, p_currency: currency }),
  getState: () => rpc<AppState>('get_state'),
  updateFamily: (patch: Partial<Pick<Family, 'name' | 'currency' | 'timezone'>> & { settings?: Partial<Family['settings']> }) =>
    rpc<AppState>('update_family', { p_patch: patch }),
  deleteFamily: (confirmName: string) => rpc<{ deleted: boolean }>('delete_family', { p_confirm: confirmName }),
  listAudit: (limit = 50) =>
    rpc<{ id: number; actor: string | null; action: string; details: Record<string, unknown>; created_at: string }[]>('list_audit', { p_limit: limit }),
  tick: () => rpc<TickResult>('tick'),

  // ---- members, joining & sign-in ----
  addMember: (name: string, role: Exclude<Role, 'owner'>, avatar?: string, relation?: string | null) =>
    rpc<{ member_id: string; invite: Invite }>('add_member',
      { p_name: name, p_role: role, p_avatar: avatar ?? null, p_relation: relation?.trim() || null }),
  createInvite: (memberId: string) => rpc<Invite>('create_invite', { p_member: memberId }),
  invitePreview: (code: string) => rpc<InvitePreview>('invite_preview', { p_code: code }),
  redeemInvite: (code: string, deviceLabel?: string) =>
    rpc<Ok & { member_id?: string; error?: string }>('redeem_invite', { p_code: code, p_label: deviceLabel ?? null }),
  setCredentials: (username: string, password: string, memberId?: string) =>
    rpc<Ok & { username: string }>('set_credentials', { p_username: username, p_password: password, p_member: memberId ?? null }),
  clearCredentials: (memberId: string) => rpc<Ok>('clear_credentials', { p_member: memberId }),
  loginWithPassword: (username: string, password: string, deviceLabel?: string) =>
    rpc<Ok & { member_id?: string; error?: string; until?: string }>('login_with_password',
      { p_username: username, p_password: password, p_label: deviceLabel ?? null }),
  listLogins: (memberId?: string) => rpc<LoginDevice[]>('list_logins', { p_member: memberId ?? null }),
  removeLogin: (userId: string) => rpc<Ok>('remove_login', { p_user_id: userId }),
  setLoginLabel: (label: string) => rpc<Ok>('set_login_label', { p_label: label }),
  updateMember: (memberId: string, patch: Record<string, unknown>) => rpc<Ok>('update_member', { p_member: memberId, p_patch: patch }),
  setRole: (memberId: string, role: Role) => rpc<Ok>('set_role', { p_member: memberId, p_role: role }),
  removeMember: (memberId: string) => rpc<Ok>('remove_member', { p_member: memberId }),

  // ---- tasks & challenges ----
  createTask: (task: TaskInput) => rpc<{ group_id: string; task_ids: string[] }>('create_task', { p_task: task }),
  updateTask: (groupId: string, patch: Partial<TaskInput>) => rpc<Ok>('update_task', { p_group: groupId, p_patch: patch }),
  archiveTask: (groupId: string) => rpc<Ok>('archive_task', { p_group: groupId }),
  listTasks: () => rpc<Task[]>('list_tasks'),
  listInstances: (from: string, to: string, memberId?: string | null) =>
    rpc<TaskInstance[]>('list_instances', { p_from: from, p_to: to, p_member: memberId ?? null }),
  listApprovals: () => rpc<TaskInstance[]>('list_approvals'),
  getInstance: (instanceId: string) => rpc<TaskInstance>('get_instance', { p_instance: instanceId }),
  submitTask: (instanceId: string, beforePath: string | null, afterPath: string | null, note: string | null) =>
    rpc<Ok>('submit_task', { p_instance: instanceId, p_before: beforePath, p_after: afterPath, p_note: note }),
  decideTask: (instanceId: string, approve: boolean, note?: string | null) =>
    rpc<Ok>('decide_task', { p_instance: instanceId, p_approve: approve, p_note: note ?? null }),
  excuseTask: (instanceId: string, note?: string | null) => rpc<Ok>('excuse_task', { p_instance: instanceId, p_note: note ?? null }),

  // ---- money, time, points ----
  wallet: (memberId: string, historyLimit = 50) => rpc<Wallet>('wallet', { p_member: memberId, p_history_limit: historyLimit }),
  history: (memberId: string, opts: { currency?: string | null; before?: string | null; limit?: number } = {}) =>
    rpc<Transaction[]>('history', { p_member: memberId, p_currency: opts.currency ?? null, p_before: opts.before ?? null, p_limit: opts.limit ?? 50 }),
  spot: (input: SpotInput) => rpc<{ ids: string[] }>('spot', { p: input }),
  reverseTransaction: (txId: string, reason: string) => rpc<Ok>('reverse_transaction', { p_tx: txId, p_reason: reason }),
  transfer: (memberId: string, amountCents: number, toPot: Extract<Pot, 'spending' | 'savings'>) =>
    rpc<Ok & { balances: Balances }>('transfer', { p_member: memberId, p_amount: amountCents, p_to: toPot }),

  // ---- pay-out to the kids' real bank accounts (managers) ----
  /** Per kid: the wallet now and how it was built up since the last pay-out (catches up pocket money first). */
  payoutSummary: () => rpc<PayoutRow[]>('payout_summary'),
  /** Settles the whole wallet. expectedCents = the amount shown; requestId = one crypto.randomUUID() per confirm sheet. */
  recordPayout: (memberId: string, expectedCents: number, requestId: string, note?: string | null) =>
    rpc<PayoutResult>('record_payout', { p_member: memberId, p_expected_cents: expectedCents, p_request: requestId, p_note: note ?? null }),

  // ---- loans (a kid borrows from a parent; repayments come off the pocket money) ----
  /** A kid asks for themselves (→ requested); a parent records a loan already given (→ active). */
  requestLoan: (input: LoanRequestInput) =>
    rpc<Loan>('request_loan', { p_member: input.member, p_amount: input.amount, p_purpose: input.purpose, p_plan: input.plan,
      p_installment: input.installment ?? null }),
  /** Parents: yes (feeCents 0 → active), yes with a one-time fee (→ offered, the kid accepts) or no. */
  decideLoan: (loanId: string, approve: boolean, note?: string | null, feeCents = 0) =>
    rpc<Loan>('decide_loan', { p_id: loanId, p_approve: approve, p_note: note ?? null, p_fee_cents: feeCents }),
  acceptLoanOffer: (loanId: string, accept: boolean) => rpc<Loan>('accept_loan_offer', { p_id: loanId, p_accept: accept }),
  /** requestId = one crypto.randomUUID() per sheet: a retry never pays twice. */
  repayLoanNow: (loanId: string, amountCents: number, requestId: string) =>
    rpc<Loan>('repay_loan_now', { p_id: loanId, p_amount: amountCents, p_request: requestId }),
  forgiveLoan: (loanId: string, note?: string | null) => rpc<Loan>('forgive_loan', { p_id: loanId, p_note: note ?? null }),
  cancelLoan: (loanId: string) => rpc<Loan>('cancel_loan', { p_id: loanId }),
  /** Parents: undo one loan repayment (the generic reverseTransaction refuses them). */
  reverseLoanRepayment: (txId: string, reason: string) => rpc<Loan>('reverse_loan_repayment', { p_tx: txId, p_reason: reason }),
  /** Kids: their own loans. Parents: every kid's, or one kid's. Others: not_allowed. */
  listLoans: (memberId?: string | null) => rpc<Loan[]>('list_loans', { p_member: memberId ?? null }),

  // ---- proud moments ("Look what I did ⭐": a kid shows something good they did on their own) ----
  /** Kids, for themselves. The same requestId twice returns the first row (safe to retry). */
  submitInitiative: (what: string, photoPath: string | null, requestId: string) =>
    rpc<Initiative>('submit_initiative', { p_what: what, p_photo: photoPath, p_request: requestId }),
  /** Kids: their own. Managers: every kid's. 'waiting' (oldest first), 'done' (last 90 days) or 'all'. */
  listInitiatives: (status: 'waiting' | 'done' | 'all' = 'waiting') => rpc<Initiative[]>('list_initiatives', { p_status: status }),
  /** Managers: reward (posts bonus rows), thanks (nothing posted) or talk (needs a note). */
  decideInitiative: (id: string, decision: InitiativeDecision, reward: { cents?: number; minutes?: number; points?: number } = {},
    note?: string | null) =>
    rpc<Initiative>('decide_initiative', { p_id: id, p_decision: decision, p_cents: reward.cents ?? 0,
      p_minutes: reward.minutes ?? 0, p_points: reward.points ?? 0, p_note: note ?? null }),
  /** The kid takes it back while it still waits. */
  cancelInitiative: (id: string) => rpc<Initiative>('cancel_initiative', { p_id: id }),

  // ---- gifts 🎁 (anyone to anyone in the family) ----
  /** The same request_id twice returns the first gift (safe to retry). A kid's money comes off their Spending. */
  giveGift: (gift: GiftInput) => rpc<Gift>('give_gift', { p: gift }),
  /** For me, from me, other gifts involving a kid (managers) and the family board. */
  listGifts: () => rpc<GiftList>('list_gifts'),
  /** The receiver unwraps it (once its day has come); money for a kid goes into their Spending. */
  unwrapGift: (id: string) => rpc<Gift>('unwrap_gift', { p_id: id }),
  thankGift: (id: string, thanks: string) => rpc<Gift>('thank_gift', { p_id: id, p_thanks: thanks }),
  useGiftVoucher: (id: string) => rpc<Gift>('use_gift_voucher', { p_id: id }),
  /** The giver takes it back while it is still wrapped. */
  cancelGift: (id: string) => rpc<Gift>('cancel_gift', { p_id: id }),

  // ---- requests, goals, targets ----
  createRequest: (kind: RequestKind, amount: number, label: string | null, note: string | null) =>
    rpc<{ id: string }>('create_request', { p_kind: kind, p_amount: amount, p_label: label, p_note: note }),
  decideRequest: (requestId: string, approve: boolean, note?: string | null) =>
    rpc<Ok>('decide_request', { p_request: requestId, p_approve: approve, p_note: note ?? null }),
  cancelRequest: (requestId: string) => rpc<Ok>('cancel_request', { p_request: requestId }),
  listRequests: (status: 'pending' | 'all' = 'pending') => rpc<MoneyRequest[]>('list_requests', { p_status: status }),
  upsertGoal: (goal: { id?: string | null; member_id?: string | null; title: string; target_cents: number; emoji?: string }) =>
    rpc<Goal>('upsert_goal', { p: goal }),
  archiveGoal: (goalId: string) => rpc<Ok>('archive_goal', { p_goal: goalId }),
  upsertTarget: (target: TargetInput) => rpc<Target>('upsert_target', { p: target }),
  archiveTarget: (targetId: string) => rpc<Ok>('archive_target', { p_target: targetId }),

  // ---- calendar & devices ----
  listEvents: (fromIso: string, toIso: string) => rpc<EventOccurrence[]>('list_events', { p_from: fromIso, p_to: toIso }),
  upsertEvent: (ev: EventInput) => rpc<{ id: string }>('upsert_event', { p: ev }),
  deleteEvent: (eventId: string) => rpc<Ok>('delete_event', { p_event: eventId }),
  listDevices: () => rpc<Device[]>('list_devices'),
  upsertDevice: (d: DeviceInput) => rpc<{ id: string }>('upsert_device', { p: d }),
  deleteDevice: (deviceId: string) => rpc<Ok>('delete_device', { p_device: deviceId }),

  // ---- real bank balance (information only) ----
  listBankBalances: (memberId: string, limit = 20) => rpc<BankBalance[]>('list_bank_balances', { p_member: memberId, p_limit: limit }),
  /** label e.g. "Revolut"; asOf YYYY-MM-DD (default today); amount may be negative (overdrawn). */
  setBankBalance: (memberId: string, amountCents: number, label?: string | null, asOf?: string | null, note?: string | null, currency?: string | null) =>
    rpc<BankBalance>('set_bank_balance', { p_member: memberId, p_amount_cents: amountCents, p_label: label ?? null, p_as_of: asOf ?? null, p_note: note ?? null, p_currency: currency ?? null }),
  deleteBankBalance: (id: string) => rpc<Ok>('delete_bank_balance', { p_id: id }),

  // ---- Money school (lessons) ----
  /** Finished lessons: managers see the whole family's, others only their own. Newest first. */
  listLessonsDone: () => rpc<LessonDone[]>('list_lessons_done'),
  /**
   * Mark a lesson finished (once). The first time, kids get +5 XP when points are switched on, and the family's
   * Money school reward (settings.lesson_reward_cents) in their Wallet when it is above 0. `answers` = the quiz's right
   * answers (option index per question): the server checks them (else invalid 'answers').
   */
  finishLesson: (lesson: string, answers: number[]) =>
    rpc<FinishLessonResult>('finish_lesson', { p_lesson: lesson, p_answers: answers }),
  /** Managers: lessons kids finished that never got the Money school reward, at today's value. */
  lessonRewardsDue: () => rpc<LessonRewardsDue>('lesson_rewards_due'),
  /**
   * Managers: reward those lessons now (into this pay-out). expectedCents = the total shown; when it changed meanwhile
   * → wrong_status (reload and show the new amounts). memberId = only that kid.
   */
  rewardPastLessons: (expectedCents: number, memberId?: string | null) =>
    rpc<{ rewarded: number; total_cents: number }>('reward_past_lessons', { p_expected_cents: expectedCents, p_member: memberId ?? null }),

  // ---- Faith: Bible time surprise ----
  /**
   * A kid tapped one of the app's own Bible App links: counted once per family-local day; the first open of the day
   * pays the family's Bible time surprise (settings.bible_reward_cents, managers only see it). A quiet no-op for
   * grown-ups, with faith off or verses hidden. `ref` = which link (a verse reference or 'home'), clipped to 40.
   */
  bibleOpened: (ref: string | null) => rpc<BibleOpened>('bible_opened', { p_ref: ref }),
  /** Managers: per active kid, the days they opened the Bible App from Sow & Grow (this month, last 7 days). */
  bibleOpensSummary: () => rpc<BibleOpensSummary>('bible_opens_summary'),

  // ---- What we need (grown-ups only; kids get not_allowed) ----
  /** 'active' = open + someone is getting it (oldest first); 'done' = bought in the last year (newest first). */
  listNeeds: (status: 'active' | 'done' | 'all' = 'active') => rpc<Need[]>('list_needs', { p_status: status }),
  /** NEED_DEFAULT_OCCASIONS first, then the family's own occasions A→Z. */
  listNeedOccasions: () => rpc<string[]>('list_need_occasions'),
  addNeed: (memberId: string, item: string, occasion: string, details?: string | null) =>
    rpc<Need>('add_need', { p_member: memberId, p_item: item, p_occasion: occasion, p_details: details ?? null }),
  /** Whoever added it, or a manager, while it is still open. */
  updateNeed: (id: string, item: string, occasion: string, details?: string | null) =>
    rpc<Need>('update_need', { p_id: id, p_item: item, p_occasion: occasion, p_details: details ?? null }),
  /** "I'll get it" (open → claimed). */
  claimNeed: (id: string) => rpc<Need>('claim_need', { p_id: id }),
  /** Claimed → open again: the person getting it, or a manager. */
  releaseNeed: (id: string) => rpc<Need>('release_need', { p_id: id }),
  /** Bought: anyone while open; once claimed, only that person or a manager. */
  completeNeed: (id: string, note?: string | null) => rpc<Need>('complete_need', { p_id: id, p_note: note ?? null }),
  /** Done → open again (clears the claim and the purchase): whoever bought it, or a manager. */
  reopenNeed: (id: string) => rpc<Need>('reopen_need', { p_id: id }),
  /** Not needed any more: whoever added it, or a manager. */
  cancelNeed: (id: string) => rpc<Need>('cancel_need', { p_id: id }),

  // ---- ask (AI helper) ----
  /** Questions asked: managers see everyone's (or one member's), others only their own. Newest first. */
  listAsks: (memberId?: string | null, limit = 50) => rpc<AskEntry[]>('list_asks', { p_member: memberId ?? null, p_limit: limit }),
  /** Ask a question. Cloud: Supabase Edge Function `ask` (Claude). Demo: built-in answers. */
  ask: (question: string) => backend().ask(question),
};

export type Api = typeof api;
