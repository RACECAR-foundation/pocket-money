// /money/gifts — Gifts 🎁 for everyone in the family: presents to unwrap, gifts I got (say thank you, use a voucher),
// gifts I gave (see the thank-you, take back one that's still wrapped), for managers the other gifts that involve a
// kid, and the family board: how many gifts each person gave and received. Part of Spotted.
import { useState } from 'react';
import { Avatar, Badge, Button, Card, EmptyState, LinkButton, PageHeader, PageSpinner, Segmented, Sheet, Textarea, cx, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useFeatures } from '../../lib/features';
import { formatDate, money } from '../../lib/format';
import { useApp } from '../../lib/session';
import type { Gift, GiftBoardRow, GiftList, Member } from '../../lib/types';
import { GIFT_KINDS, OCCASIONS } from './giftMeta';
import { giftError } from './giftUtils';
import { isStale, useData, useDelayed, useReloadOn, whenText } from './moneyUtils';
import { LoadFailed, PhotoSheet, QuickChips, SheetActions, SkeletonRows, TxPhoto } from './parts';

const THANKS_IDEAS = ['Thank you so much! 💛', 'I love it! 🤗', 'You made my day 😊', 'Thank you, God bless you 🙏'];

export function GiftsPage() {
  const { me, family, isManager, state } = useApp();
  const features = useFeatures();
  const list = useData(() => api.listGifts(), [me?.id]);
  useReloadOn(state, list.reload);
  const [open, setOpen] = useState<string | null>(null);
  if (!me || !family) return <PageSpinner />;
  const on = features.on('spotted');
  const data = list.data;
  const all = data ? [...data.for_me, ...data.from_me, ...data.family] : [];
  const shown = open ? all.find((g) => g.id === open) ?? null : null;
  const wrapped = (data?.for_me ?? []).filter((g) => g.status === 'wrapped');
  const opened = (data?.for_me ?? []).filter((g) => g.status === 'opened');

  return (
    <div className="space-y-5">
      <PageHeader title="Gifts 🎁" back subtitle="Giving and receiving, with a thankful heart." />
      {on ? (
        <LinkButton to="/money/gifts/new" size="lg" block icon="gift">Give a gift</LinkButton>
      ) : (
        <Card><EmptyState className="!py-4" emoji="💤" title="Giving gifts is switched off" message="A parent can switch it on again (it’s part of Spotted). Gifts already given can still be unwrapped." /></Card>
      )}

      <GiftsBody list={list} render={(d) => (
        <>
          {wrapped.length > 0 && (
            <Section title="To unwrap" id="unwrap">
              <ul className="grid grid-cols-2 gap-2">
                {wrapped.map((g) => <li key={g.id}><Present gift={g} onUnwrapped={async () => { await list.reload(); setOpen(g.id); }} /></li>)}
              </ul>
            </Section>
          )}
          <Section title="Gifts for me">
            <GiftRows items={opened} viewer={me} onOpen={setOpen} empty="Gifts you unwrap show here." />
          </Section>
          <Section title="Gifts I gave">
            <GiftRows items={d.from_me} viewer={me} onOpen={setOpen} empty="Nothing yet. A picture, a verse or a few kind words make a lovely gift!" />
          </Section>
          {isManager && d.family.length > 0 && (
            <Section title="Other gifts in the family" hint="Gifts that involve a kid, so you know what’s going on.">
              <GiftRows items={d.family} viewer={me} onOpen={setOpen} empty="" />
            </Section>
          )}
          <Board rows={d.board} />
        </>
      )} />

      {shown && <GiftSheet gift={shown} onClose={() => setOpen(null)} onChanged={list.reload} />}
      <div className="h-12" aria-hidden="true" />
    </div>
  );
}

function GiftsBody({ list, render }: { list: ReturnType<typeof useData<GiftList>>; render: (d: GiftList) => React.ReactNode }) {
  const skeleton = useDelayed(list.loading);
  if (list.loading) return skeleton ? <SkeletonRows rows={3} /> : <div className="h-24" aria-hidden="true" />;
  if (list.error && !list.data) return <LoadFailed message={list.error} onRetry={list.reload} />;
  if (!list.data) return null;
  return <div className={cx('space-y-5', list.refreshing && 'opacity-80')}>{render(list.data)}</div>;
}

function Section({ title, hint, id, children }: { title: string; hint?: string; id?: string; children: React.ReactNode }) {
  const hid = `gifts-${title.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <section id={id} aria-labelledby={hid} className="scroll-mt-20 space-y-2">
      <h2 id={hid} className="px-1 text-sm font-bold uppercase tracking-wide text-muted">{title}</h2>
      {hint && <p className="px-1 text-[14px] text-muted">{hint}</p>}
      {children}
    </section>
  );
}

/** A wrapped present: who it's from, and Unwrap (or the day it opens). */
function Present({ gift, onUnwrapped }: { gift: Gift; onUnwrapped: () => Promise<void> }) {
  const { membersById, refresh } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const from = membersById[gift.giver_id];
  const occ = OCCASIONS[gift.occasion];
  const unwrap = async () => {
    setBusy(true);
    try {
      await api.unwrapGift(gift.id);
      await refresh();
      await onUnwrapped();
    } catch (e) {
      toast.show(giftError(e), 'error');
      if (isStale(e)) await onUnwrapped();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="flex h-full flex-col items-center gap-2 text-center">
      <span className="text-5xl" aria-hidden="true">🎁</span>
      <p className="text-[15px] font-bold leading-tight">From {from?.display_name ?? 'someone'}</p>
      <Badge tone="accent"><span aria-hidden="true">{occ.emoji}</span>{occ.label}</Badge>
      {gift.can_unwrap ? (
        <Button size="sm" block loading={busy} onClick={unwrap}>Unwrap</Button>
      ) : (
        <p className="text-[13px] font-semibold text-muted">Opens on {gift.open_on ? formatDate(gift.open_on) : 'its day'}</p>
      )}
    </Card>
  );
}

function GiftRows({ items, viewer, onOpen, empty }: { items: Gift[]; viewer: Member; onOpen: (id: string) => void; empty: string }) {
  const { membersById, family, now } = useApp();
  if (items.length === 0) return empty ? <Card><p className="text-[15px] text-muted">{empty}</p></Card> : null;
  const tz = family?.timezone ?? 'Europe/Amsterdam';
  return (
    <Card padded={false} className="overflow-hidden">
      <ul className="divide-y divide-line">
        {items.map((g) => {
          const mine = g.giver_id === viewer.id;
          const other = membersById[mine ? g.receiver_id : g.giver_id];
          const k = g.kind ? GIFT_KINDS[g.kind] : null;
          const who = g.giver_id !== viewer.id && g.receiver_id !== viewer.id
            ? `${membersById[g.giver_id]?.display_name ?? 'Someone'} → ${membersById[g.receiver_id]?.display_name ?? 'someone'}`
            : mine ? `To ${other?.display_name ?? 'someone'}` : `From ${other?.display_name ?? 'someone'}`;
          return (
            <li key={g.id}>
              <button type="button" onClick={() => onOpen(g.id)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-surface-2">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-xl" aria-hidden="true">{k?.emoji ?? '🎁'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-semibold">{k ? `${k.label}${g.title ? `: ${g.title}` : ''}` : 'A wrapped gift'}</span>
                  <span className="block text-[13px] text-muted">{who} · {OCCASIONS[g.occasion].emoji} {OCCASIONS[g.occasion].label} · {whenText(g.created_at, tz, now())}</span>
                </span>
                <GiftStatus gift={g} />
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function GiftStatus({ gift }: { gift: Gift }) {
  if (gift.status === 'wrapped') return <Badge tone="warn"><span aria-hidden="true">🎁</span>Wrapped</Badge>;
  if (gift.thanks) return <Badge tone="good"><span aria-hidden="true">🙏</span>Thanked</Badge>;
  if (gift.kind === 'voucher' && gift.used_at) return <Badge tone="neutral"><span aria-hidden="true">✅</span>Used</Badge>;
  return <Badge tone="accent"><span aria-hidden="true">✨</span>Unwrapped</Badge>;
}

/** The whole gift: what's inside, the card, the thank-you; and the actions for the viewer. */
function GiftSheet({ gift, onClose, onChanged }: { gift: Gift; onClose: () => void; onChanged: () => Promise<void> }) {
  const { me, membersById, family, refresh } = useApp();
  const toast = useToast();
  const [thanks, setThanks] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  if (!me || !family) return null;
  const from = membersById[gift.giver_id];
  const to = membersById[gift.receiver_id];
  const fromName = gift.giver_id === me.id ? 'You' : from?.display_name ?? 'Someone';
  const toName = gift.receiver_id === me.id ? 'you' : to?.display_name ?? 'someone';
  const k = gift.kind ? GIFT_KINDS[gift.kind] : null;
  const occ = OCCASIONS[gift.occasion];

  const act = async (what: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(what);
    try {
      await fn();
      toast.show(ok, 'success');
      await Promise.all([refresh(), onChanged()]);
      if (what === 'cancel') onClose();
    } catch (e) {
      toast.show(giftError(e), 'error');
      if (isStale(e)) await Promise.all([refresh(), onChanged()]);
    } finally {
      setBusy(null);
    }
  };

  const footer = gift.can_thank ? (
    <SheetActions onCancel={onClose} cancelLabel="Later">
      <Button size="lg" icon="heart" disabled={!thanks.trim()} loading={busy === 'thank'}
        onClick={() => act('thank', () => api.thankGift(gift.id, thanks.trim()), `Thank-you sent to ${from?.display_name ?? 'them'} 🙏`)}>
        Say thank you
      </Button>
    </SheetActions>
  ) : undefined;

  return (
    <Sheet open onClose={() => !busy && onClose()} title={gift.hidden ? 'A wrapped gift 🎁' : `${k?.emoji ?? '🎁'} ${k?.label ?? 'Gift'}${gift.title ? `: ${gift.title}` : ''}`} footer={footer}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-muted">
          {from && <Avatar member={from} size="xs" />} {fromName} → {toName} · {occ.emoji} {occ.label}
        </div>

        {gift.hidden ? (
          <p className="text-[16px]">It’s a surprise! {gift.can_unwrap ? 'Unwrap it to see what’s inside.' : `You can unwrap it on ${gift.open_on ? formatDate(gift.open_on, { long: true }) : 'its day'}.`}</p>
        ) : (
          <div className="space-y-3 rounded-2xl border border-line/70 bg-surface p-4">
            {gift.photo_path && (
              <TxPhoto path={gift.photo_path} alt={gift.title ?? 'The picture'} className="max-h-72 w-full !object-contain" onOpen={() => setBig(true)} />
            )}
            {gift.kind === 'money' && <p className="text-3xl font-extrabold text-good">{money(gift.cents, family.currency)}</p>}
            {gift.kind === 'verse' && gift.title && <p className="text-[14px] font-bold uppercase tracking-wide text-muted">{gift.title}</p>}
            {gift.kind === 'voucher' && gift.title && <p className="text-xl font-extrabold">🎟️ {gift.title}</p>}
            {gift.body && (
              <p className={cx('whitespace-pre-wrap [overflow-wrap:anywhere]', gift.kind === 'verse' || gift.kind === 'poem' ? 'font-serif text-[17px] italic leading-relaxed' : 'text-[16px] leading-relaxed')}>
                {gift.body}
              </p>
            )}
            {gift.note && <p className="rounded-xl bg-surface-2 px-3 py-2 text-[15px]"><span aria-hidden="true">💌 </span>{gift.note}</p>}
          </div>
        )}

        {gift.status === 'wrapped' && gift.giver_id === me.id && (
          <p className="text-[15px] text-muted">
            Still wrapped{gift.open_on ? `: ${toName} can unwrap it on ${formatDate(gift.open_on, { long: true })}` : ''}.
          </p>
        )}
        {gift.kind === 'voucher' && gift.used_at && <p className="text-[15px] font-semibold text-muted">✅ Used on {formatDate(gift.used_at.slice(0, 10))}</p>}
        {gift.thanks && (
          <p className="rounded-xl bg-good-soft px-3 py-2 text-[15px] font-semibold text-good">
            <span aria-hidden="true">🙏 </span>“{gift.thanks}” <span className="font-normal text-muted">— {gift.receiver_id === me.id ? 'you' : to?.display_name ?? 'them'}</span>
          </p>
        )}

        {gift.can_thank && (
          <div className="space-y-2">
            <Textarea label={`Say thank you to ${from?.display_name ?? 'them'}`} rows={2} maxLength={300} value={thanks} onChange={(e) => setThanks(e.target.value)} />
            <QuickChips label="Thank-you ideas" options={THANKS_IDEAS} value={thanks} onPick={setThanks} />
          </div>
        )}
        {gift.can_use && (
          <Button variant="secondary" block icon="check" loading={busy === 'use'}
            onClick={() => act('use', () => api.useGiftVoucher(gift.id), 'Voucher used ✅')}>
            We used this voucher
          </Button>
        )}
        {gift.can_cancel && (
          <Button variant="ghost" size="sm" icon="close" loading={busy === 'cancel'}
            onClick={() => act('cancel', () => api.cancelGift(gift.id), 'Gift taken back')}>
            Take it back
          </Button>
        )}
      </div>
      {big && gift.photo_path && <PhotoSheet path={gift.photo_path} alt={gift.title ?? 'The picture'} onClose={() => setBig(false)} />}
    </Sheet>
  );
}

/** How many gifts each person gave and received (this year or all time). Everyone in the family sees this. */
function Board({ rows }: { rows: GiftBoardRow[] }) {
  const { membersById, me } = useApp();
  const [period, setPeriod] = useState<'year' | 'all'>('year');
  const list = rows.filter((r) => membersById[r.member_id]);
  const g = (r: GiftBoardRow) => (period === 'year' ? r.given_year : r.given);
  const rcv = (r: GiftBoardRow) => (period === 'year' ? r.received_year : r.received);
  const total = list.reduce((s, r) => s + g(r), 0);
  return (
    <section aria-labelledby="gifts-board" className="space-y-2">
      <h2 id="gifts-board" className="px-1 text-sm font-bold uppercase tracking-wide text-muted">Giving in our family</h2>
      <Card className="space-y-3">
        <Segmented<'year' | 'all'> label="Period" value={period} onChange={setPeriod}
          options={[{ value: 'year', label: 'This year' }, { value: 'all', label: 'All time' }]} />
        <table className="w-full text-[15px]">
          <caption className="sr-only">Gifts given and received per person</caption>
          <thead>
            <tr className="text-left text-[13px] text-muted">
              <th scope="col" className="pb-1 font-semibold">Who</th>
              <th scope="col" className="pb-1 text-right font-semibold">🎁 Given</th>
              <th scope="col" className="pb-1 text-right font-semibold">💝 Received</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((r) => {
              const m = membersById[r.member_id];
              return (
                <tr key={r.member_id} className={cx(r.member_id === me?.id && 'font-bold')}>
                  <th scope="row" className="py-2 text-left font-semibold">
                    <span className="flex items-center gap-2"><Avatar member={m} size="xs" />{m.display_name}</span>
                  </th>
                  <td className="py-2 text-right tabular-nums">{g(r)}</td>
                  <td className="py-2 text-right tabular-nums">{rcv(r)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="text-[14px] text-muted">
          {total === 0 ? 'No gifts yet. Who will be the first?' : `${total} gift${total === 1 ? '' : 's'} given in our family. “Freely you received, so freely give.” Matthew 10:8`}
        </p>
      </Card>
    </section>
  );
}
