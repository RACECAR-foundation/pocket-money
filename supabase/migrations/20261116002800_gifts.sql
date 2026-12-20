-- Gifts 🎁: anyone in the family gives a gift to anyone else in the family, for Christmas, a birthday or just
-- because, to practise giving, receiving and saying thank you. Part of Spotted (the 'spotted' switch, no new key).
-- * Kinds: picture (photo required), verse, story, poem, message, money, voucher (a promise like "breakfast in bed",
--   or a real voucher with an optional code in the body).
-- * A gift arrives wrapped. open_on (optional) keeps it wrapped until that day (family time zone); the receiver
--   unwraps it. Until then only the giver (and grown-ups looking after a kid involved) can see what is inside.
-- * After unwrapping the receiver can say thank you once, and mark a voucher as used.
-- * Money: a kid gives from their own Spending (never more than they have): a 'spend' row with label 'gift' when
--   they give. A kid receiving money gets a 'gift' row when they unwrap it. Money between two grown-ups is not
--   tracked here (use a voucher). The giver can take back a gift until it is unwrapped; a kid's money comes back
--   as a 'reversal' row. Ledger rows use source 'gift' / id / 'from' | 'to' | 'refund' (never twice).
-- * Who sees what: the giver and the receiver; managers also see every gift that involves a kid (safety), except
--   what is inside a gift to themselves before they unwrap it. Everyone sees the family board (given / received).
-- * Photos are filed in the giver's own folder; the receiver may read it once the gift is unwrapped.
-- * Limits: 20 gifts per giver per family-timezone day (taken-back ones count). request_id makes sending idempotent.

-- ---------- 1. table ----------
create table if not exists public.gifts (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  giver_id uuid not null references public.members(id) on delete cascade,
  receiver_id uuid not null references public.members(id) on delete cascade,
  kind text not null check (kind in ('picture','verse','story','poem','message','money','voucher')),
  occasion text not null default 'just_because'
    check (occasion in ('christmas','birthday','easter','thank_you','just_because','other')),
  title text check (char_length(title) <= 80),
  body text check (char_length(body) <= 3000),
  note text check (char_length(note) <= 300),
  photo_path text,
  cents int not null default 0 check (cents between 0 and 100000),
  open_on date,
  status text not null default 'wrapped' check (status in ('wrapped','opened','cancelled')),
  opened_at timestamptz,
  thanks text check (char_length(thanks) <= 300),
  thanked_at timestamptz,
  used_at timestamptz,
  cancelled_at timestamptz,
  request_id uuid not null,
  created_at timestamptz not null default app.now(),
  constraint gifts_request_uq unique (giver_id, request_id),
  constraint gifts_not_self check (giver_id <> receiver_id),
  constraint gifts_money check ((kind = 'money') = (cents > 0))
);
create index if not exists gifts_family_idx on public.gifts(family_id, created_at);
create index if not exists gifts_receiver_idx on public.gifts(receiver_id, status);
create index if not exists gifts_giver_idx on public.gifts(giver_id, created_at);
alter table public.gifts enable row level security;
revoke all on public.gifts from public, anon, authenticated;

-- ---------- 2. helpers ----------
-- May `me` see this gift at all? Giver, receiver, or a manager when a kid is involved.
create or replace function app.gift_visible(g public.gifts, me public.members) returns boolean
language sql stable as $$
  select g.family_id = me.family_id and g.status <> 'cancelled' and (
       g.giver_id = me.id or g.receiver_id = me.id
    or (app.is_manager(me.role) and exists (select 1 from public.members k
                                             where k.id in (g.giver_id, g.receiver_id) and k.role = 'kid'))) $$;

create or replace function app.gift_json(g public.gifts, me public.members) returns jsonb
language plpgsql stable as $$
declare f public.families; hidden boolean; v_today date;
begin
  select * into f from public.families where id = g.family_id;
  v_today := app.today(f);
  -- The receiver doesn't see what is inside until they unwrap it.
  hidden := g.receiver_id = me.id and g.status = 'wrapped';
  return jsonb_build_object(
    'id', g.id, 'giver_id', g.giver_id, 'receiver_id', g.receiver_id, 'occasion', g.occasion, 'open_on', g.open_on,
    'status', g.status, 'created_at', g.created_at, 'opened_at', g.opened_at,
    'thanks', g.thanks, 'thanked_at', g.thanked_at, 'used_at', g.used_at, 'hidden', hidden,
    'kind', case when hidden then null else g.kind end,
    'title', case when hidden then null else g.title end,
    'body', case when hidden then null else g.body end,
    'note', case when hidden then null else g.note end,
    'photo_path', case when hidden then null else g.photo_path end,
    'cents', case when hidden then 0 else g.cents end,
    'can_unwrap', g.receiver_id = me.id and g.status = 'wrapped' and (g.open_on is null or g.open_on <= v_today),
    'can_thank', g.receiver_id = me.id and g.status = 'opened' and g.thanks is null,
    'can_use', g.receiver_id = me.id and g.status = 'opened' and g.kind = 'voucher' and g.used_at is null,
    'can_cancel', g.giver_id = me.id and g.status = 'wrapped');
end $$;

create or replace function app.get_gift(p_family uuid, p_id uuid) returns public.gifts
language plpgsql stable as $$
declare g public.gifts;
begin
  select * into g from public.gifts where id = p_id and family_id = p_family;
  if not found then raise exception 'not_found' using detail = 'gift'; end if;
  return g;
end $$;

-- Whitespace tidied at the ends (stories and poems keep their line breaks); null when empty.
create or replace function app.gift_text(p jsonb, k text, maxlen int) returns text language plpgsql immutable as $$
declare v text;
begin
  if p is null or p->k is null or jsonb_typeof(p->k) = 'null' then return null; end if;
  if jsonb_typeof(p->k) <> 'string' then raise exception 'invalid' using detail = k; end if;
  v := nullif(btrim(replace(p->>k, E'\r', ''), E' \t\n'), '');
  if char_length(v) > maxlen then raise exception 'invalid' using detail = k; end if;
  return v;
end $$;

-- ---------- 3. RPCs ----------
-- p: { receiver_id, kind, occasion?, title?, body?, note?, photo_path?, cents?, open_on? (YYYY-MM-DD), request_id }
create or replace function public.give_gift(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me public.members; r public.members; f public.families; g public.gifts; v_req uuid; v_kind text; v_occ text;
        v_title text; v_body text; v_note text; v_photo text; v_cents int; v_open date; v_folder text; v_today date;
begin
  me := app.me();
  select * into f from public.families where id = me.family_id;
  perform app.require_feature(app.settings(f), 'spotted');
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'invalid' using detail = 'gift'; end if;
  v_req := app.to_uuid(p->>'request_id', 'request_id');
  if v_req is null then raise exception 'invalid' using detail = 'request_id'; end if;
  -- one at a time per giver, so the repeat check, the balance and the limits below can't race
  perform 1 from public.members where id = me.id for update;
  select * into g from public.gifts where giver_id = me.id and request_id = v_req;
  if found then return app.gift_json(g, me); end if;

  r := app.get_member(f.id, app.to_uuid(p->>'receiver_id', 'receiver_id'));
  if r.id = me.id then raise exception 'invalid' using detail = 'receiver_id'; end if;
  v_kind := p->>'kind';
  if v_kind is null or v_kind not in ('picture','verse','story','poem','message','money','voucher') then
    raise exception 'invalid' using detail = 'kind';
  end if;
  v_occ := coalesce(nullif(p->>'occasion', ''), 'just_because');
  if v_occ not in ('christmas','birthday','easter','thank_you','just_because','other') then
    raise exception 'invalid' using detail = 'occasion';
  end if;
  v_title := app.gift_text(p, 'title', 80);
  v_body := app.gift_text(p, 'body', 3000);
  v_note := app.gift_text(p, 'note', 300);
  v_cents := app.int_in(p, 'cents', 0, 100000);
  v_photo := app.text_in(p, 'photo_path', 300);
  if v_photo is not null then
    perform app.check_path(f.id, v_photo);
    v_folder := f.id::text || '/' || me.id::text || '/';
    if left(v_photo, length(v_folder)) <> v_folder or not app.photo_exists(v_photo) then
      raise exception 'invalid' using detail = 'photo_path';
    end if;
  end if;
  v_today := app.today(f);
  if p->>'open_on' is not null and p->>'open_on' <> '' then
    v_open := app.try_date(p->>'open_on');
    if v_open is null or v_open > v_today + 366 then raise exception 'invalid' using detail = 'open_on'; end if;
    if v_open <= v_today then v_open := null; end if;  -- today or earlier: ready to unwrap now
  end if;

  -- what each kind needs
  if v_kind = 'picture' and v_photo is null then raise exception 'invalid' using detail = 'photo_path'; end if;
  if v_kind in ('verse','story','poem','message') and v_body is null then raise exception 'invalid' using detail = 'body'; end if;
  if v_kind = 'voucher' and v_title is null then raise exception 'invalid' using detail = 'title'; end if;
  if v_kind = 'money' then
    if v_cents = 0 then raise exception 'invalid' using detail = 'cents'; end if;
    -- money is only tracked when a kid is involved (two grown-ups: give a voucher instead)
    if me.role <> 'kid' and r.role <> 'kid' then raise exception 'invalid' using detail = 'money_adults'; end if;
    if me.role = 'kid' and app.bal(me.id, 'spending') < v_cents then raise exception 'insufficient'; end if;
  elsif v_cents <> 0 then
    raise exception 'invalid' using detail = 'cents';
  end if;

  if (select count(*) from public.gifts
       where giver_id = me.id and (created_at at time zone f.timezone)::date = v_today) >= 20 then
    raise exception 'invalid' using detail = 'too_many_today';
  end if;

  insert into public.gifts(family_id, giver_id, receiver_id, kind, occasion, title, body, note, photo_path, cents,
                           open_on, request_id)
  values (f.id, me.id, r.id, v_kind, v_occ, v_title, v_body, v_note, v_photo, v_cents, v_open, v_req)
  returning * into g;

  if v_kind = 'money' and me.role = 'kid' then
    perform app.post(f.id, me.id, 'money', 'spending', -v_cents, 'spend', 'gift',
                     'Gift for ' || r.display_name || ' 🎁', me.id, 'gift', g.id, 'from');
  end if;
  perform app.audit(f.id, me.id, 'gift.give',
                    jsonb_build_object('gift', g.id, 'to', r.id, 'kind', v_kind, 'occasion', v_occ, 'cents', v_cents,
                                       'open_on', v_open));
  return app.gift_json(g, me);
end $$;

-- Everything I can see: for_me (newest first), from_me (newest first), family (managers: other gifts that involve
-- a kid, last 365 days) and the board (gifts given / received per active member, this year and all time).
create or replace function public.list_gifts() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me public.members; f public.families; ys date;
begin
  me := app.me();
  select * into f from public.families where id = me.family_id;
  ys := make_date(extract(year from app.today(f))::int, 1, 1);
  return jsonb_build_object(
    'for_me', coalesce((select jsonb_agg(app.gift_json(g, me) order by g.created_at desc, g.id)
                          from public.gifts g where g.receiver_id = me.id and g.status <> 'cancelled'), '[]'::jsonb),
    'from_me', coalesce((select jsonb_agg(app.gift_json(g, me) order by g.created_at desc, g.id)
                           from (select * from public.gifts where giver_id = me.id and status <> 'cancelled'
                                  order by created_at desc limit 200) g), '[]'::jsonb),
    'family', case when app.is_manager(me.role) then coalesce((select jsonb_agg(app.gift_json(g, me) order by g.created_at desc, g.id)
                 from (select * from public.gifts x
                        where x.family_id = f.id and x.giver_id <> me.id and x.receiver_id <> me.id
                          and x.created_at >= app.now() - interval '365 days' and app.gift_visible(x, me)
                        order by x.created_at desc limit 200) g), '[]'::jsonb) else '[]'::jsonb end,
    'board', coalesce((select jsonb_agg(jsonb_build_object(
                 'member_id', m.id,
                 'given', (select count(*) from public.gifts g where g.giver_id = m.id and g.status <> 'cancelled'),
                 'received', (select count(*) from public.gifts g where g.receiver_id = m.id and g.status <> 'cancelled'),
                 'given_year', (select count(*) from public.gifts g where g.giver_id = m.id and g.status <> 'cancelled'
                                  and (g.created_at at time zone f.timezone)::date >= ys),
                 'received_year', (select count(*) from public.gifts g where g.receiver_id = m.id and g.status <> 'cancelled'
                                     and (g.created_at at time zone f.timezone)::date >= ys))
               order by app.role_rank(m.role), m.display_name)
               from public.members m where m.family_id = f.id and m.active), '[]'::jsonb),
    'to_unwrap', (select count(*) from public.gifts g where g.receiver_id = me.id and g.status = 'wrapped'
                    and (g.open_on is null or g.open_on <= app.today(f))));
end $$;

-- The receiver unwraps a gift (once its day has come). Money for a kid goes into their Spending now.
create or replace function public.unwrap_gift(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me public.members; f public.families; g public.gifts; giver public.members;
begin
  me := app.me();
  select * into f from public.families where id = me.family_id;
  g := app.get_gift(f.id, p_id);
  if g.receiver_id <> me.id then raise exception 'not_allowed'; end if;
  perform 1 from public.members where id = me.id for update;
  select * into g from public.gifts where id = g.id for update;
  if g.status <> 'wrapped' then raise exception 'wrong_status' using detail = 'gift'; end if;
  if g.open_on is not null and g.open_on > app.today(f) then raise exception 'wrong_status' using detail = 'too_early'; end if;
  update public.gifts set status = 'opened', opened_at = app.now() where id = g.id returning * into g;
  if g.kind = 'money' and me.role = 'kid' then
    select * into giver from public.members where id = g.giver_id;
    perform app.post(f.id, me.id, 'money', 'spending', g.cents, 'gift', 'gift',
                     'Gift from ' || giver.display_name || ' 🎁', g.giver_id, 'gift', g.id, 'to', null, g.photo_path);
  end if;
  perform app.audit(f.id, me.id, 'gift.unwrap', jsonb_build_object('gift', g.id, 'from', g.giver_id, 'kind', g.kind));
  return app.gift_json(g, me);
end $$;

create or replace function public.thank_gift(p_id uuid, p_thanks text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me public.members; g public.gifts; v text := nullif(regexp_replace(btrim(coalesce(p_thanks, '')), '\s+', ' ', 'g'), '');
begin
  me := app.me();
  g := app.get_gift(me.family_id, p_id);
  if g.receiver_id <> me.id then raise exception 'not_allowed'; end if;
  if v is null or char_length(v) > 300 then raise exception 'invalid' using detail = 'thanks'; end if;
  select * into g from public.gifts where id = g.id for update;
  if g.status <> 'opened' or g.thanks is not null then raise exception 'wrong_status' using detail = 'gift'; end if;
  update public.gifts set thanks = v, thanked_at = app.now() where id = g.id returning * into g;
  perform app.audit(me.family_id, me.id, 'gift.thank', jsonb_build_object('gift', g.id, 'to', g.giver_id, 'thanks', v));
  return app.gift_json(g, me);
end $$;

create or replace function public.use_gift_voucher(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me public.members; g public.gifts;
begin
  me := app.me();
  g := app.get_gift(me.family_id, p_id);
  if g.receiver_id <> me.id then raise exception 'not_allowed'; end if;
  select * into g from public.gifts where id = g.id for update;
  if g.kind <> 'voucher' or g.status <> 'opened' or g.used_at is not null then
    raise exception 'wrong_status' using detail = 'gift';
  end if;
  update public.gifts set used_at = app.now() where id = g.id returning * into g;
  perform app.audit(me.family_id, me.id, 'gift.use', jsonb_build_object('gift', g.id, 'from', g.giver_id, 'title', g.title));
  return app.gift_json(g, me);
end $$;

-- The giver takes back a gift that hasn't been unwrapped yet. A kid's money comes back to their Spending.
create or replace function public.cancel_gift(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me public.members; g public.gifts; x public.transactions; v_id uuid;
begin
  me := app.me();
  g := app.get_gift(me.family_id, p_id);
  if g.giver_id <> me.id then raise exception 'not_allowed'; end if;
  perform 1 from public.members where id = me.id for update;
  select * into g from public.gifts where id = g.id for update;
  if g.status <> 'wrapped' then raise exception 'wrong_status' using detail = 'gift'; end if;
  update public.gifts set status = 'cancelled', cancelled_at = app.now() where id = g.id returning * into g;
  select * into x from public.transactions
   where source_type = 'gift' and source_id = g.id and source_key = 'from' and reversed_by is null for update;
  if found then
    v_id := app.post(x.family_id, x.member_id, 'money', x.pot, -x.amount, 'reversal', 'gift',
                     'Gift taken back 🎁', me.id, 'gift', g.id, 'refund');
    if v_id is not null then update public.transactions set reversed_by = v_id where id = x.id; end if;
  end if;
  perform app.audit(me.family_id, me.id, 'gift.cancel', jsonb_build_object('gift', g.id, 'to', g.receiver_id, 'kind', g.kind));
  return app.gift_json(g, me);
end $$;

-- ---------- 4. photos: the receiver may see the picture once the gift is unwrapped ----------
-- Identical to 20261116001000_gift_photos.sql plus the gifts line.
create or replace function public.can_read_photo(p_path text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me public.members; parts text[] := string_to_array(coalesce(p_path, ''), '/');
begin
  select mb.* into me from public.member_logins l join public.members mb on mb.id = l.member_id
   where l.user_id = auth.uid() and mb.active;
  if not found or parts[1] is distinct from me.family_id::text then return false; end if;
  if parts[2] = 'avatars' or parts[2] = me.id::text or app.is_manager(me.role) then return true; end if;
  return exists (select 1 from public.task_instances i join public.tasks t on t.id = i.task_id
                  where i.family_id = me.family_id and t.created_by = me.id
                    and (i.before_path = p_path or i.after_path = p_path))
      or exists (select 1 from public.transactions x
                  where x.family_id = me.family_id and x.created_by = me.id and x.photo_path = p_path)
      or exists (select 1 from public.gifts g
                  where g.family_id = me.family_id and g.receiver_id = me.id and g.status = 'opened'
                    and g.photo_path = p_path);
end $$;

-- ---------- 5. grants (Supabase grants EXECUTE on new functions by default, so revoke first) ----------
revoke all on function app.gift_visible(public.gifts, public.members) from public, anon, authenticated;
revoke all on function app.gift_json(public.gifts, public.members) from public, anon, authenticated;
revoke all on function app.get_gift(uuid, uuid) from public, anon, authenticated;
revoke all on function app.gift_text(jsonb, text, int) from public, anon, authenticated;

revoke all on function public.give_gift(jsonb) from public, anon, authenticated;
revoke all on function public.list_gifts() from public, anon, authenticated;
revoke all on function public.unwrap_gift(uuid) from public, anon, authenticated;
revoke all on function public.thank_gift(uuid, text) from public, anon, authenticated;
revoke all on function public.use_gift_voucher(uuid) from public, anon, authenticated;
revoke all on function public.cancel_gift(uuid) from public, anon, authenticated;
revoke all on function public.can_read_photo(text) from public, anon, authenticated;

grant execute on function public.give_gift(jsonb) to authenticated;
grant execute on function public.list_gifts() to authenticated;
grant execute on function public.unwrap_gift(uuid) to authenticated;
grant execute on function public.thank_gift(uuid, text) to authenticated;
grant execute on function public.use_gift_voucher(uuid) to authenticated;
grant execute on function public.cancel_gift(uuid) to authenticated;
grant execute on function public.can_read_photo(text) to authenticated;
