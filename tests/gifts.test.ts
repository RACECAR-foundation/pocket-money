// Gifts 🎁 (migration 20261116002800): anyone in the family gives anyone else a gift (a picture, verse, story, poem,
// message, money or voucher), optionally wrapped until a day. The receiver unwraps it, says thank you and uses a
// voucher. A kid's money gift comes out of their own Spending.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { balance, clock, expectCode, makeDb, makeFamily, q, uid, type Fam, type Person } from './helpers';
import { describeAudit } from '../src/features/family/audit';
import type { Member } from '../src/lib/types';

let db: PGlite;
beforeAll(async () => { db = await makeDb(); });
afterAll(() => { clock.now = null; });

const give = (from: Person, to: Person, gift: Record<string, unknown>, request = uid()) =>
  from.rpc<any>('give_gift', { p: { receiver_id: to.id, request_id: request, ...gift } });
const list = (who: Person) => who.rpc<any>('list_gifts');
const ledger = (id: string) => q<any>(db,
  `select member_id, kind, pot, amount, label, reason, source_key, created_by from public.transactions
    where source_type = 'gift' and source_id = $1 order by created_at, source_key`, [id]);

describe('gifts', () => {
  let f: Fam;
  beforeAll(async () => {
    f = await makeFamily(db, { Sam: 'kid', Mia: 'kid', Mum: 'parent', Oma: 'grandparent' });
  });

  it('a kid gives a poem to Mum; Mum sees only who it is from until she unwraps it', async () => {
    clock.now = '2026-12-20T09:00:00Z';
    const req = uid();
    const poem = await give(f.Sam, f.Mum, { kind: 'poem', occasion: 'christmas', title: 'For Mum',
      body: '  Roses are red,\nviolets are blue  \n', note: 'Love, Sam' }, req);
    expect(poem).toMatchObject({ giver_id: f.Sam.id, receiver_id: f.Mum.id, kind: 'poem', occasion: 'christmas',
      title: 'For Mum', body: 'Roses are red,\nviolets are blue', note: 'Love, Sam', status: 'wrapped', hidden: false,
      can_cancel: true, can_unwrap: false, cents: 0, open_on: null });
    // the same request id gives back the same gift
    expect((await give(f.Sam, f.Mum, { kind: 'message', body: 'Other' }, req)).id).toBe(poem.id);

    const mum = await list(f.Mum);
    expect(mum.for_me).toHaveLength(1);
    expect(mum.for_me[0]).toMatchObject({ id: poem.id, hidden: true, kind: null, title: null, body: null, note: null,
      can_unwrap: true, can_cancel: false, can_thank: false });
    expect(mum.to_unwrap).toBe(1);

    const opened = await f.Mum.rpc<any>('unwrap_gift', { p_id: poem.id });
    expect(opened).toMatchObject({ status: 'opened', hidden: false, kind: 'poem', body: 'Roses are red,\nviolets are blue',
      can_thank: true, can_use: false, can_unwrap: false });
    await expectCode(f.Mum.rpc('unwrap_gift', { p_id: poem.id }), 'wrong_status', 'gift');
    await expectCode(f.Sam.rpc('cancel_gift', { p_id: poem.id }), 'wrong_status', 'gift');

    const thanked = await f.Mum.rpc<any>('thank_gift', { p_id: poem.id, p_thanks: '  Thank you,   I love it! ' });
    expect(thanked).toMatchObject({ thanks: 'Thank you, I love it!', can_thank: false });
    await expectCode(f.Mum.rpc('thank_gift', { p_id: poem.id, p_thanks: 'Again' }), 'wrong_status', 'gift');
    // Sam sees the thank-you
    const sam = await list(f.Sam);
    expect(sam.from_me.map((g: any) => [g.id, g.thanks])).toEqual([[poem.id, 'Thank you, I love it!']]);
  });

  it('what each kind needs, and who can give to whom', async () => {
    clock.now = '2026-12-20T09:05:00Z';
    await expectCode(give(f.Sam, f.Sam, { kind: 'message', body: 'Hi me' }), 'invalid', 'receiver_id');
    await expectCode(give(f.Sam, f.Mia, { kind: 'cake', body: 'x' }), 'invalid', 'kind');
    await expectCode(give(f.Sam, f.Mia, { kind: 'message', body: 'x', occasion: 'party' }), 'invalid', 'occasion');
    await expectCode(give(f.Sam, f.Mia, { kind: 'story', body: '   ' }), 'invalid', 'body');
    await expectCode(give(f.Sam, f.Mia, { kind: 'verse' }), 'invalid', 'body');
    await expectCode(give(f.Sam, f.Mia, { kind: 'picture' }), 'invalid', 'photo_path');
    await expectCode(give(f.Sam, f.Mia, { kind: 'voucher', body: 'no title' }), 'invalid', 'title');
    await expectCode(give(f.Sam, f.Mia, { kind: 'money' }), 'invalid', 'cents');
    await expectCode(give(f.Sam, f.Mia, { kind: 'message', body: 'x', cents: 100 }), 'invalid', 'cents');
    await expectCode(give(f.Sam, f.Mia, { kind: 'story', body: 'x'.repeat(3001) }), 'invalid', 'body');
    await expectCode(give(f.Sam, f.Mia, { kind: 'message', body: 'x', open_on: '2028-01-01' }), 'invalid', 'open_on');
    // the photo must be in the giver's own folder
    await expectCode(give(f.Sam, f.Mia, { kind: 'picture', photo_path: `${f.familyId}/${f.Mia.id}/a.jpg` }), 'invalid', 'photo_path');
    // money between two grown-ups isn't tracked here
    await expectCode(give(f.Mum, f.owner, { kind: 'money', cents: 500 }), 'invalid', 'money_adults');
    // grown-ups give each other other gifts; a grandparent gives a parent a verse
    const v = await give(f.Oma, f.Mum, { kind: 'verse', title: 'Proverbs 11:25', body: 'The liberal soul shall be made fat.' });
    expect(v.status).toBe('wrapped');
    // nothing to see in another family
    const other = await makeFamily(db, { Zed: 'kid' }, 'Other Family');
    await expectCode(give(other.Zed, f.Sam, { kind: 'message', body: 'hi' }), 'not_found', 'member');
    await expectCode(other.owner.rpc('unwrap_gift', { p_id: v.id }), 'not_found', 'gift');
  });

  it('a kid gives money from their own Spending; it arrives when the receiver unwraps it', async () => {
    clock.now = '2026-12-20T10:00:00Z';
    await f.Mum.rpc('spot', { p: { member_id: f.Sam.id, direction: 'plus', cents: 1000, reason: 'Pocket' } });
    expect(await balance(db, f.Sam.id, 'spending')).toBe(1000);
    await expectCode(give(f.Sam, f.Mia, { kind: 'money', cents: 1001 }), 'insufficient');

    const g = await give(f.Sam, f.Mia, { kind: 'money', cents: 300, occasion: 'christmas', note: 'Buy sweets' });
    expect(await balance(db, f.Sam.id, 'spending')).toBe(700);
    expect(await balance(db, f.Mia.id, 'spending')).toBe(0);
    expect(await ledger(g.id)).toEqual([{ member_id: f.Sam.id, kind: 'spend', pot: 'spending', amount: -300, label: 'gift',
      reason: 'Gift for Mia 🎁', source_key: 'from', created_by: f.Sam.id }]);

    await f.Mia.rpc('unwrap_gift', { p_id: g.id });
    expect(await balance(db, f.Mia.id, 'spending')).toBe(300);
    expect((await ledger(g.id)).map((r) => [r.member_id, r.kind, r.amount, r.reason, r.source_key]))
      .toEqual([[f.Sam.id, 'spend', -300, 'Gift for Mia 🎁', 'from'], [f.Mia.id, 'gift', 300, 'Gift from Sam 🎁', 'to']]);

    // a kid gives Dad money: it only comes off Sam's Spending (Dad has it in real life)
    const d = await give(f.Sam, f.owner, { kind: 'money', cents: 200 });
    await f.owner.rpc('unwrap_gift', { p_id: d.id });
    expect(await balance(db, f.Sam.id, 'spending')).toBe(500);
    expect(await balance(db, f.owner.id, 'spending')).toBe(0);

    // a grandparent gives a kid money: nothing comes off the grandparent
    const o = await give(f.Oma, f.Sam, { kind: 'money', cents: 1500, occasion: 'birthday' });
    expect(await ledger(o.id)).toEqual([]);
    await f.Sam.rpc('unwrap_gift', { p_id: o.id });
    expect(await balance(db, f.Sam.id, 'spending')).toBe(2000);
    expect(await balance(db, f.Oma.id, 'spending')).toBe(0);
  });

  it('wrapped until a day: no unwrapping before it; taking a gift back refunds a kid', async () => {
    clock.now = '2026-12-20T11:00:00Z';
    const before = await balance(db, f.Sam.id, 'spending');
    const g = await give(f.Sam, f.Mia, { kind: 'money', cents: 100, occasion: 'christmas', open_on: '2026-12-25' });
    expect(g.open_on).toBe('2026-12-25');
    const mia = await list(f.Mia);
    expect(mia.for_me.find((x: any) => x.id === g.id)).toMatchObject({ hidden: true, can_unwrap: false, open_on: '2026-12-25', cents: 0 });
    await expectCode(f.Mia.rpc('unwrap_gift', { p_id: g.id }), 'wrong_status', 'too_early');

    // today's date counts as "now"
    const today = await give(f.Sam, f.Mia, { kind: 'message', body: 'Hi', open_on: '2026-12-20' });
    expect(today.open_on).toBeNull();

    // only the giver can take it back, and only while wrapped
    await expectCode(f.Mia.rpc('cancel_gift', { p_id: g.id }), 'not_allowed');
    await f.Sam.rpc('cancel_gift', { p_id: g.id });
    expect(await balance(db, f.Sam.id, 'spending')).toBe(before);
    expect((await ledger(g.id)).map((r) => [r.kind, r.amount, r.source_key])).toEqual([['spend', -100, 'from'], ['reversal', 100, 'refund']]);
    await expectCode(f.Sam.rpc('cancel_gift', { p_id: g.id }), 'wrong_status', 'gift');
    // a taken-back gift disappears from both lists
    expect((await list(f.Mia)).for_me.map((x: any) => x.id)).not.toContain(g.id);
    expect((await list(f.Sam)).from_me.map((x: any) => x.id)).not.toContain(g.id);

    // on the day it can be unwrapped
    const xmas = await give(f.Mum, f.Mia, { kind: 'story', body: 'Once upon a time…', open_on: '2026-12-25' });
    clock.now = '2026-12-24T22:59:00Z';   // 23:59 in Amsterdam
    await expectCode(f.Mia.rpc('unwrap_gift', { p_id: xmas.id }), 'wrong_status', 'too_early');
    clock.now = '2026-12-24T23:00:00Z';   // midnight in Amsterdam
    expect((await f.Mia.rpc<any>('unwrap_gift', { p_id: xmas.id })).body).toBe('Once upon a time…');
  });

  it('vouchers can be used once, by the receiver, after unwrapping', async () => {
    clock.now = '2026-12-25T08:00:00Z';
    const v = await give(f.Mia, f.Mum, { kind: 'voucher', title: 'Breakfast in bed', body: 'Any Saturday' });
    await expectCode(f.Mum.rpc('use_gift_voucher', { p_id: v.id }), 'wrong_status', 'gift');
    const opened = await f.Mum.rpc<any>('unwrap_gift', { p_id: v.id });
    expect(opened.can_use).toBe(true);
    await expectCode(f.Mia.rpc('use_gift_voucher', { p_id: v.id }), 'not_allowed');
    const used = await f.Mum.rpc<any>('use_gift_voucher', { p_id: v.id });
    expect(used.used_at).not.toBeNull();
    expect(used.can_use).toBe(false);
    await expectCode(f.Mum.rpc('use_gift_voucher', { p_id: v.id }), 'wrong_status', 'gift');
  });

  it('who sees what: managers see gifts that involve a kid, others only their own', async () => {
    clock.now = '2026-12-25T09:00:00Z';
    const kidToKid = await give(f.Mia, f.Sam, { kind: 'message', body: 'You are the best brother' });
    const adults = await give(f.Mum, f.owner, { kind: 'voucher', title: 'Dinner out' });
    const toMum = await give(f.Sam, f.Mum, { kind: 'message', body: 'Secret for Mum' });

    const owner = await list(f.owner);
    const famIds = owner.family.map((g: any) => g.id);
    expect(famIds).toContain(kidToKid.id);
    expect(famIds).toContain(toMum.id);                 // Dad may see what Sam gives Mum
    expect(owner.family.find((g: any) => g.id === toMum.id).body).toBe('Secret for Mum');
    expect(famIds).not.toContain(adults.id);            // it's for him: in for_me, still wrapped
    expect(owner.for_me.find((g: any) => g.id === adults.id)).toMatchObject({ hidden: true, title: null });

    const mum = await list(f.Mum);
    expect(mum.family.map((g: any) => g.id)).not.toContain(toMum.id);   // hers to unwrap, not peek at
    expect(mum.for_me.find((g: any) => g.id === toMum.id).hidden).toBe(true);

    // grandparents and kids don't get the family list
    expect((await list(f.Oma)).family).toEqual([]);
    expect((await list(f.Sam)).family).toEqual([]);
  });

  it('the board counts gifts given and received per person, for everyone to see', async () => {
    const counts = async (who: Person) => Object.fromEntries((await list(who)).board.map((b: any) =>
      [b.member_id, [b.given, b.received]]));
    const fromSam = await counts(f.Sam);
    expect(fromSam).toEqual(await counts(f.Oma));
    const n = await q<any>(db, `select giver_id, receiver_id from public.gifts where family_id = $1 and status <> 'cancelled'`, [f.familyId]);
    for (const p of [f.owner, f.Mum, f.Oma, f.Sam, f.Mia]) {
      expect(fromSam[p.id]).toEqual([n.filter((x) => x.giver_id === p.id).length, n.filter((x) => x.receiver_id === p.id).length]);
    }
    const row = (await list(f.Sam)).board.find((b: any) => b.member_id === f.Sam.id);
    expect(row.given_year).toBe(row.given);
    // a new year starts again at 0 for "this year"
    clock.now = '2027-01-01T09:00:00Z';
    const ny = (await list(f.Sam)).board.find((b: any) => b.member_id === f.Sam.id);
    expect(ny).toMatchObject({ given: row.given, given_year: 0, received_year: 0 });
  });

  it('pictures: the receiver may see the photo only once the gift is unwrapped', async () => {
    clock.now = '2027-01-02T09:00:00Z';
    const path = `${f.familyId}/${f.Sam.id}/drawing.jpg`;
    const g = await give(f.Sam, f.Oma, { kind: 'picture', photo_path: path, title: 'Our house' });
    expect(await f.Oma.rpc('can_read_photo', { p_path: path })).toBe(false);
    expect((await list(f.Oma)).for_me.find((x: any) => x.id === g.id).photo_path).toBeNull();
    await f.Oma.rpc('unwrap_gift', { p_id: g.id });
    expect(await f.Oma.rpc('can_read_photo', { p_path: path })).toBe(true);
    expect(await f.Mia.rpc('can_read_photo', { p_path: path })).toBe(false);
  });

  it('switched off with Spotted; at most 20 a day; the activity log reads well', async () => {
    clock.now = '2027-01-03T09:00:00Z';
    for (let i = 0; i < 20; i++) await give(f.Mum, f.Sam, { kind: 'message', body: `Note ${i}` });
    await expectCode(give(f.Mum, f.Sam, { kind: 'message', body: 'One more' }), 'invalid', 'too_many_today');

    const st = await f.owner.rpc<any>('get_state');
    const members = st.members as Member[];
    const rows = await f.owner.rpc<any[]>('list_audit', { p_limit: 200 });
    for (const r of rows.filter((x) => x.action.startsWith('gift.'))) {
      const t = describeAudit(r as any, Object.fromEntries(members.map((m) => [m.id, m])), 'EUR');
      expect(t.known, r.action).toBe(true);
      expect(t.text, r.action).not.toMatch(/gift\.|undefined|null|someone who left/);
    }

    await f.owner.rpc('update_family', { p_patch: { settings: { features: { spotted: false } } } });
    await expectCode(give(f.Sam, f.Mia, { kind: 'message', body: 'Hi' }), 'feature_off', 'spotted');
    // gifts already given can still be listed and unwrapped
    expect((await list(f.Sam)).for_me.length).toBeGreaterThan(0);
  });
});
