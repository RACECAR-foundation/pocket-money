// /money/gifts/new — Give a gift 🎁: who → what for → what kind → the gift itself → keep it wrapped until? → check → give.
// Anyone in the family can give anyone else a gift (kids too). A kid's money gift comes out of their own Spending;
// money between two grown-ups isn't tracked here (a voucher is offered instead). Part of Spotted.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  AmountInput, Avatar, Button, Card, EmptyState, Input, LinkButton, MemberPicker, PageHeader, PageSpinner, PhotoCapture, Select,
  Sheet, Textarea, cx, useToast,
} from '../../components/ui';
import { api } from '../../lib/api';
import { useFeatures } from '../../lib/features';
import { addDays, formatDate, money, todayISO } from '../../lib/format';
import { uploadPhoto } from '../../lib/photos';
import { useApp } from '../../lib/session';
import { useHoldUpdates } from '../../lib/updates';
import type { GiftKind, GiftOccasion } from '../../lib/types';
import { VERSES } from '../faith/verses';
import { GIFT_KINDS, GIFT_KIND_ORDER, OCCASIONS, OCCASION_ORDER, VOUCHER_IDEAS } from './giftMeta';
import { giftError } from './giftUtils';
import { isStale } from './moneyUtils';
import { QuickChips, SheetActions } from './parts';

const NOTE_IDEAS = ['Merry Christmas! 🎄', 'Happy birthday! 🎂', 'Thank you for everything 🙏', 'I love you 💛'];
// Verses that suit a gift (World English Bible, from the app's own list).
const GIFT_VERSES = VERSES.filter((v) => v.themes.some((t) => ['give', 'christmas', 'thanks', 'family', 'kids', 'grace', 'faith', 'parents', 'grandparents'].includes(t)));

/** The next 25 December on or after today (YYYY-MM-DD). */
function nextChristmas(today: string): string {
  const y = Number(today.slice(0, 4));
  const xmas = `${y}-12-25`;
  return today <= xmas ? xmas : `${y + 1}-12-25`;
}

export function GiveGiftPage() {
  const { me, family, members, membersById, balancesOf, refresh, now } = useApp();
  const features = useFeatures();
  const toast = useToast();
  const [params] = useSearchParams();
  const others = useMemo(() => members.filter((m) => m.id !== me?.id), [members, me?.id]);
  const asked = params.get('to');
  const tz = family?.timezone ?? 'Europe/Amsterdam';
  const today = todayISO(tz, now());

  const [to, setTo] = useState<string | null>(asked && others.some((m) => m.id === asked) ? asked : others.length === 1 ? others[0].id : null);
  const [occasion, setOccasion] = useState<GiftOccasion | null>(today.slice(5, 7) === '12' && today.slice(8) <= '26' ? 'christmas' : null);
  const [kind, setKind] = useState<GiftKind | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [verseId, setVerseId] = useState('');
  const [note, setNote] = useState('');
  const [cents, setCents] = useState<number | null>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [uploaded, setUploaded] = useState<{ blob: Blob; path: string } | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [openOn, setOpenOn] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [sendError, setSendError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);
  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current); }, []);
  useHoldUpdates(!!(kind || title.trim() || body.trim() || photo || note.trim()) && !done);

  if (!me || !family) return <PageSpinner />;
  const cur = family.currency;
  const amKid = me.role === 'kid';
  const receiver = to ? membersById[to] : undefined;
  const name = receiver?.display_name ?? 'them';
  // Money is only tracked when a kid gives or gets it.
  const moneyOk = amKid || receiver?.role === 'kid' || !receiver;
  const mySpending = balancesOf(me.id).spending;
  const faithOn = features.on('faith');

  const choosePhoto = (b: Blob | null) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = b ? URL.createObjectURL(b) : null;
    setPreview(previewRef.current);
    setPhoto(b);
    setUploaded(null);
    setPhotoFailed(false);
  };
  const pickVerse = (id: string) => {
    setVerseId(id);
    const v = GIFT_VERSES.find((x) => x.id === id);
    if (v) { setTitle(v.ref); setBody(v.text); }
  };
  const pickKind = (k: GiftKind) => {
    if (k !== kind) { setTitle(''); setBody(''); setVerseId(''); setCents(null); }
    setKind(k);
  };

  const t = title.trim();
  const b = body.trim();
  const c = kind === 'money' ? cents ?? 0 : 0;
  const tooMuch = kind === 'money' && amKid && c > Math.max(0, mySpending);
  const openDate = openOn && openOn > today ? openOn : null;
  const missing = [
    !receiver && 'who',
    !occasion && 'what it’s for',
    !kind && 'what kind of gift',
    kind === 'picture' && !photo && 'a picture',
    (kind === 'verse' || kind === 'story' || kind === 'poem' || kind === 'message') && !b && (kind === 'verse' ? 'the verse' : `the ${GIFT_KINDS[kind].label.toLowerCase()}`),
    kind === 'voucher' && !t && 'what the voucher is for',
    kind === 'money' && !moneyOk && 'a different kind of gift (money between grown-ups isn’t kept here)',
    kind === 'money' && moneyOk && c <= 0 && 'how much',
    tooMuch && `a smaller amount (you have ${money(Math.max(0, mySpending), cur)})`,
    openOn && openOn > addDays(today, 366) && 'an opening day within a year',
  ].filter(Boolean) as string[];
  const ready = missing.length === 0;

  const reset = () => {
    choosePhoto(null); setKind(null); setTitle(''); setBody(''); setVerseId(''); setNote(''); setCents(null); setOpenOn('');
    setConfirm(false); setSendError(null); setDone(null); setRequestId(crypto.randomUUID());
    window.scrollTo({ top: 0 });
  };

  const send = async (withPhoto = true) => {
    if (!receiver || !kind || !occasion || !ready || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setSendError(null);
    setPhotoFailed(false);
    try {
      let path: string | null = null;
      if (withPhoto && photo) {
        if (uploaded?.blob === photo) path = uploaded.path;
        else {
          try {
            // Filed in the giver's own folder; the receiver may see it once they unwrap the gift.
            path = await uploadPhoto(family.id, me.id, photo);
            setUploaded({ blob: photo, path });
          } catch {
            setPhotoFailed(true);
            return;
          }
        }
      }
      await api.giveGift({
        receiver_id: receiver.id, kind, occasion, request_id: requestId,
        title: t || null, body: b || null, note: note.trim() || null, photo_path: path,
        cents: kind === 'money' ? c : undefined, open_on: openDate,
      });
      await refresh();
      toast.show(`Gift given to ${receiver.display_name} 🎁`, 'success');
      setConfirm(false);
      setDone(receiver.display_name);
    } catch (e) {
      const msg = giftError(e);
      setSendError(msg);
      if (isStale(e)) { toast.show(msg, 'error'); await refresh(); }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="space-y-4">
        <PageHeader title="Give a gift 🎁" back="/money/gifts" />
        <Card tone="good" className="space-y-3 text-center" role="status">
          <p className="text-4xl" aria-hidden="true">🎁</p>
          <p className="text-lg font-bold">Wrapped and given! {done} can unwrap it {openDate ? `on ${formatDate(openDate, { long: true })}` : 'now'}.</p>
          <p className="text-[15px] text-muted">“It is more blessed to give than to receive.” Acts 20:35</p>
          <div className="flex gap-2">
            <LinkButton to="/money/gifts" variant="secondary" size="lg" className="flex-1">My gifts</LinkButton>
            <Button size="lg" className="flex-1" icon="gift" onClick={reset}>Give another</Button>
          </div>
        </Card>
      </div>
    );
  }

  if (others.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="Give a gift 🎁" back="/money/gifts" />
        <Card><EmptyState emoji="👪" title="Nobody else here yet" message="Gifts are for the people in your family." /></Card>
      </div>
    );
  }

  let n = 0;
  const kindMeta = kind ? GIFT_KINDS[kind] : null;

  return (
    <div className="space-y-5">
      <PageHeader title="Give a gift 🎁" back="/money/gifts" subtitle="Something to show you care. It doesn’t have to cost money." />

      {/* Who */}
      <section aria-labelledby="gift-who" className="space-y-2">
        <h2 id="gift-who" className="px-1 text-[15px] font-bold">{++n}. Who is it for?</h2>
        <MemberPicker label="Who is it for" members={others} value={to} onChange={(id) => setTo(id)} showRole />
      </section>

      {/* Occasion */}
      <section aria-labelledby="gift-why" className="space-y-2">
        <h2 id="gift-why" className="px-1 text-[15px] font-bold">{++n}. What is it for?</h2>
        <div role="group" aria-label="Occasion" className="flex flex-wrap gap-2">
          {OCCASION_ORDER.map((o) => (
            <button
              key={o} type="button" aria-pressed={occasion === o} onClick={() => setOccasion(o)}
              className={cx('min-h-11 rounded-full border px-3.5 text-[15px] font-semibold transition', occasion === o ? 'border-transparent bg-accent-strong text-white' : 'border-line bg-surface hover:bg-surface-2')}
            >
              <span aria-hidden="true">{OCCASIONS[o].emoji} </span>{OCCASIONS[o].label}
            </button>
          ))}
        </div>
      </section>

      {/* Kind */}
      <section aria-labelledby="gift-kind" className="space-y-2">
        <h2 id="gift-kind" className="px-1 text-[15px] font-bold">{++n}. What kind of gift?</h2>
        <div role="group" aria-label="Kind of gift" className="grid grid-cols-2 gap-2">
          {GIFT_KIND_ORDER.map((k) => {
            const on = kind === k;
            const off = k === 'money' && !moneyOk;
            return (
              <button
                key={k} type="button" aria-pressed={on} disabled={off} onClick={() => pickKind(k)}
                className={cx(
                  'flex min-h-16 flex-col items-start justify-center rounded-2xl border-2 px-3 py-2 text-left transition active:scale-[0.98] disabled:opacity-50',
                  on ? 'border-accent-strong bg-accent-soft' : 'border-line/70 bg-surface hover:bg-surface-2',
                )}
              >
                <span className="text-[16px] font-bold"><span aria-hidden="true">{GIFT_KINDS[k].emoji} </span>{GIFT_KINDS[k].label}</span>
                <span className="text-[13px] text-muted">{off ? 'Only with a kid' : GIFT_KINDS[k].hint}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* The gift itself */}
      {kind && kindMeta && (
        <section aria-labelledby="gift-what" className="space-y-3">
          <h2 id="gift-what" className="px-1 text-[15px] font-bold">{++n}. Your {kindMeta.label.toLowerCase()}</h2>
          <Card className="space-y-3">
            {kind === 'picture' && (
              <>
                <PhotoCapture label="📷 Take or choose a picture" value={photo} onChange={choosePhoto} capture={false}
                  hint={`${name} sees it when they unwrap the gift. Parents can see it too.`} />
                <Input label="Title" optional maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Our family at the beach" />
              </>
            )}
            {kind === 'verse' && (
              <>
                {faithOn && (
                  <Select
                    label="Pick a verse" optional value={verseId} onChange={(e) => pickVerse(e.target.value)} placeholder="Choose one, or type your own below"
                    options={GIFT_VERSES.map((v) => ({ value: v.id, label: `${v.ref}: ${v.text.length > 50 ? `${v.text.slice(0, 50)}…` : v.text}` }))}
                  />
                )}
                <Input label="Where it is in the Bible" optional maxLength={80} value={title} onChange={(e) => { setTitle(e.target.value); setVerseId(''); }} placeholder="Luke 2:11" />
                <Textarea label="The verse" rows={4} maxLength={3000} value={body} onChange={(e) => { setBody(e.target.value); setVerseId(''); }} />
              </>
            )}
            {(kind === 'story' || kind === 'poem' || kind === 'message') && (
              <>
                {kind !== 'message' && <Input label="Title" optional maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />}
                <Textarea
                  label={kind === 'message' ? 'Your message' : kind === 'poem' ? 'Your poem' : 'Your story'}
                  rows={kind === 'message' ? 4 : 8} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)}
                  hint={kind === 'message' ? `Tell ${name} what you love about them, or thank them for something.` : undefined}
                />
              </>
            )}
            {kind === 'voucher' && (
              <>
                <Input label="The voucher is for" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Breakfast in bed" />
                <QuickChips label="Voucher ideas" options={VOUCHER_IDEAS} value={title} onPick={setTitle} />
                <Textarea label="Details" optional rows={2} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)}
                  hint="When or how it can be used. For a real gift card, you can add the code here." />
              </>
            )}
            {kind === 'money' && (
              <>
                <AmountInput kind="money" label="How much?" value={cents} onChange={setCents} max={100_000} chips={[100, 200, 500]} />
                <p className="text-[14px] text-muted">
                  {amKid
                    ? `It comes out of your spending money (you have ${money(Math.max(0, mySpending), cur)}). ${name} gets it when they unwrap the gift.`
                    : `It goes into ${name}’s spending money when they unwrap the gift.`}
                </p>
              </>
            )}
          </Card>
        </section>
      )}

      {/* Card + opening day */}
      {kind && (
        <section aria-labelledby="gift-card" className="space-y-3">
          <h2 id="gift-card" className="px-1 text-[15px] font-bold">{++n}. A card and when to open it <span className="font-normal text-muted">(optional)</span></h2>
          <Card className="space-y-3">
            {kind !== 'message' && (
              <>
                <Textarea label="A note on the card" optional rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
                <QuickChips label="Card ideas" options={NOTE_IDEAS} value={note} onPick={setNote} />
              </>
            )}
            <Input
              type="date" label="Keep it wrapped until" optional value={openOn} min={today} max={addDays(today, 366)}
              onChange={(e) => setOpenOn(e.target.value)} hint="Leave empty to let them open it straight away."
            />
            <div className="flex flex-wrap gap-2">
              {today < nextChristmas(today) && (
                <Button variant="secondary" size="sm" onClick={() => setOpenOn(nextChristmas(today))}>🎄 Christmas Day</Button>
              )}
              {openOn && <Button variant="ghost" size="sm" onClick={() => setOpenOn('')}>Open straight away</Button>}
            </div>
          </Card>
        </section>
      )}

      <div className="space-y-2">
        <Button block size="lg" icon="check" disabled={!ready} onClick={() => { setSendError(null); setPhotoFailed(false); setConfirm(true); }}>Check</Button>
        {!ready && <p className="text-center text-[14px] font-semibold text-muted" aria-live="polite">Still needed: {missing.join(' · ')}</p>}
      </div>
      <div className="h-8" aria-hidden="true" />

      {confirm && receiver && kind && occasion && (
        <Sheet
          open onClose={() => !busy && setConfirm(false)} title={`Your gift for ${name}`}
          footer={
            photoFailed ? (
              <div className="space-y-2">
                <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-center text-[15px] font-semibold text-warn">⚠️ The picture didn’t send.</p>
                <Button size="lg" block icon="reset" loading={busy} onClick={() => send(true)}>Try again</Button>
              </div>
            ) : (
              <SheetActions onCancel={() => setConfirm(false)} cancelLabel="Go back">
                <Button size="lg" icon="gift" loading={busy} onClick={() => send(true)}>Wrap it and give</Button>
              </SheetActions>
            )
          }
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-muted">
              <Avatar member={receiver} size="xs" /> For {name} · {OCCASIONS[occasion].emoji} {OCCASIONS[occasion].label}
            </div>
            <div className="space-y-2 rounded-2xl border border-line/70 bg-surface p-4">
              <p className="text-[15px] font-bold"><span aria-hidden="true">{kindMeta?.emoji} </span>{kindMeta?.label}{t ? `: ${t}` : ''}</p>
              {kind === 'picture' && preview && <img src={preview} alt="Your picture" className="max-h-60 w-full rounded-xl object-contain" />}
              {kind === 'money' && <p className="text-2xl font-extrabold text-good">{money(c, cur)}</p>}
              {b && <p className="whitespace-pre-wrap text-[15px] [overflow-wrap:anywhere]">{b.length > 400 ? `${b.slice(0, 400)}…` : b}</p>}
              {note.trim() && <p className="rounded-xl bg-surface-2 px-3 py-2 text-[15px]"><span aria-hidden="true">💌 </span>{note.trim()}</p>}
            </div>
            <p className="text-[15px]">
              {openDate ? `${name} can unwrap it on ${formatDate(openDate, { long: true })}.` : `${name} can unwrap it straight away.`}
              {' '}Until then it stays a surprise. You can take it back before it’s unwrapped.
            </p>
            {kind === 'money' && amKid && <p className="text-[14px] text-muted">{money(c, cur)} comes off your spending money now.</p>}
            {sendError && <p role="alert" className="rounded-xl bg-bad-soft px-3 py-2 text-[15px] font-semibold text-bad">{sendError}</p>}
          </div>
        </Sheet>
      )}
    </div>
  );
}
