-- =====================================================================
-- AUR Leads — Step 18: sending accounts, "How did it go?", visits, quieter outreach
--   • Each brand sends from its own Gmail: Studio, Printing Studio, Venture (everything else)
--   • An email never goes out from the wrong account: no connected account = not sent
--   • Calls: a "No answer" outcome; WhatsApp: "Did not send" puts a follow-up back
--   • Visits: plan about 10 Prayagraj visits a week, grouped by area, and log them on the spot
--   • Outreach: a lower daily email limit (15)
-- Needs steps 12–17. Run once in Supabase → SQL Editor. Safe to re-run.
-- =====================================================================
set lock_timeout = '20s';
set statement_timeout = '5min';

do $$ begin
  if to_regprocedure('log_call(jsonb)') is null then
    raise exception 'Run step 17 (17_home_contacted_review.sql) first, then this file.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Sending accounts: one Gmail per brand
-- ---------------------------------------------------------------------
create table if not exists senders (
  brand          text primary key check (brand in ('studio', 'printing', 'venture')),
  email          text not null,                -- the address mail must come from
  from_name      text not null,                -- shown as the sender name
  signature      text,                         -- added under every email from this account
  mail_url       text,                         -- Web app URL of the Gmail script deployed IN THAT ACCOUNT
  verified_email text,                         -- the account the script really runs in (from the last test)
  verified_at    timestamptz,
  quota_left     int,
  last_sent_at   timestamptz,
  last_check_at  timestamptz,                  -- when that inbox was last checked for replies
  last_error     text,
  updated_at     timestamptz not null default now()
);
alter table senders enable row level security;
drop policy if exists owner_all on senders;
create policy owner_all on senders for all to authenticated using (true) with check (true);
grant select, insert, update on senders to authenticated;
grant all on senders to service_role;

insert into senders (brand, email, from_name, signature) values
  ('studio',   'withaurstudio@gmail.com',         'Shashank Mishra · AUR Studio',          E'Shashank Mishra\nAUR Studio · Prayagraj'),
  ('printing', 'withaurprintingstudio@gmail.com', 'Shashank Mishra · AUR Printing Studio', E'Shashank Mishra\nAUR Printing Studio · Prayagraj'),
  ('venture',  'withaurventure@gmail.com',        'Shashank Mishra · AUR Venture',         E'Shashank Mishra\nAUR Venture · Prayagraj')
on conflict (brand) do nothing;

-- which account each message sequence uses
alter table outreach add column if not exists send_as text check (send_as in ('studio', 'printing', 'venture'));
alter table outreach add column if not exists sender_email text;
update outreach set send_as = case when brand = 'printing' then 'printing' else 'studio' end where send_as is null;

create or replace function outreach_default_sender() returns trigger
language plpgsql as $$
begin
  new.send_as := coalesce(new.send_as, case when new.brand = 'printing' then 'printing' else 'studio' end);
  return new;
end $$;
drop trigger if exists outreach_sender on outreach;
create trigger outreach_sender before insert on outreach for each row execute function outreach_default_sender();

-- the app changes which account a sequence uses (only before its first email has gone)
create or replace function set_outreach_sender(p_id uuid, p_send_as text) returns void
language plpgsql security invoker as $$
begin
  if p_send_as not in ('studio', 'printing', 'venture') then raise exception 'Unknown sending account'; end if;
  update outreach set send_as = p_send_as, updated_at = now() where id = p_id and gmail_thread_id is null;
end $$;
grant execute on function set_outreach_sender(uuid, text) to authenticated, service_role;

-- the email functions report each send and each inbox check here
create or replace function sender_report(p_brand text, p jsonb) returns void
language plpgsql security invoker as $$
begin
  update senders set
    verified_email = coalesce(nullif(lower(p->>'account'), ''), verified_email),
    verified_at    = case when p ? 'account' then now() else verified_at end,
    quota_left     = coalesce((p->>'quota')::int, quota_left),
    last_sent_at   = case when (p->>'sent')::boolean then now() else last_sent_at end,
    last_check_at  = case when (p->>'checked')::boolean then now() else last_check_at end,
    last_error     = case when p ? 'error' then nullif(left(p->>'error', 240), '') else last_error end,
    updated_at     = now()
  where brand = p_brand;
end $$;
grant execute on function sender_report(text, jsonb) to authenticated, service_role;

-- an inbox check, found by the Gmail address that sent it
create or replace function sender_checked(p_account text) returns text
language plpgsql security invoker as $$
declare b text;
begin
  select brand into b from senders where lower(email) = lower(p_account) or lower(verified_email) = lower(p_account) limit 1;
  if b is not null then perform sender_report(b, jsonb_build_object('checked', true, 'account', p_account)); end if;
  return b;
end $$;
grant execute on function sender_checked(text) to service_role;

-- Settings → Sending accounts
create or replace function senders_overview() returns jsonb
language sql stable security invoker as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'brand', s.brand, 'email', s.email, 'from_name', s.from_name, 'signature', s.signature,
    'connected', s.mail_url is not null, 'mail_url', s.mail_url,
    'verified_email', s.verified_email, 'verified_at', s.verified_at, 'quota_left', s.quota_left,
    'last_sent_at', s.last_sent_at, 'last_check_at', s.last_check_at, 'last_error', s.last_error,
    'state', case when s.mail_url is null then 'none'
                  when s.verified_email is not null and lower(s.verified_email) <> lower(s.email) then 'bad'
                  when s.verified_email is null then 'warn'
                  when s.last_error is not null and coalesce(s.last_sent_at, '-infinity') < s.updated_at - interval '1 minute' then 'warn'
                  when s.last_check_at is null or s.last_check_at < now() - interval '2 hours' then 'warn'
                  else 'ok' end,
    'sent_7d', (select count(*) from outreach_log g join outreach o on o.id = g.outreach_id
                where o.send_as = s.brand and g.channel = 'email' and g.status = 'sent' and g.created_at > now() - interval '7 days'),
    'replies_7d', (select count(*) from outreach o where o.send_as = s.brand and o.replied_via = 'email' and o.replied_at > now() - interval '7 days'),
    'waiting', (select count(*) from outreach o where o.send_as = s.brand and o.state = 'active' and o.email_to is not null and o.email_ok
                and o.next_step_at <= now())
  ) order by array_position(array['studio', 'printing', 'venture'], s.brand)), '[]')
  from senders s
$$;
grant execute on function senders_overview() to authenticated;

create or replace function save_sender(p jsonb) returns void
language plpgsql security invoker as $$
declare b text := p->>'brand'; e text := lower(trim(p->>'email')); u text := nullif(trim(p->>'mail_url'), '');
begin
  if b not in ('studio', 'printing', 'venture') then raise exception 'Unknown sending account'; end if;
  if e !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'That email address does not look right'; end if;
  if u is not null and u !~ '^https://script\.google\.com/(a/[^/]+/)?macros/s/[A-Za-z0-9_-]+/exec$' then
    raise exception 'Paste the Web app URL from Deploy → Manage deployments (it starts with https://script.google.com/macros/s/ and ends with /exec)';
  end if;
  update senders set
    email = e,
    from_name = coalesce(nullif(trim(p->>'from_name'), ''), from_name),
    signature = nullif(trim(p->>'signature'), ''),
    -- a new script or a new address needs a fresh test
    verified_email = case when mail_url is distinct from u or email <> e then null else verified_email end,
    verified_at = case when mail_url is distinct from u or email <> e then null else verified_at end,
    mail_url = u, last_error = null, updated_at = now()
  where brand = b;
end $$;
grant execute on function save_sender(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Calls: "No answer"   (outcome: meet | cb | prop | won | no | bad | na)
-- ---------------------------------------------------------------------
create or replace function log_call(p jsonb) returns text
language plpgsql security invoker as $$
declare l leads; oc text := p->>'outcome'; at timestamptz := nullif(p->>'at', '')::timestamptz;
        note text := nullif(trim(p->>'note'), ''); took text := (select string_agg(x, ', ') from jsonb_array_elements_text(case when jsonb_typeof(p->'took') = 'array' then p->'took' else '[]'::jsonb end) x);
        via text := coalesce(nullif(p->>'via', ''), 'call');
        label text; new_status lead_status_t;
begin
  select * into l from leads where id = (p->>'lead_id')::uuid;
  if l.id is null then raise exception 'Lead not found'; end if;
  label := case oc when 'meet' then 'Interested' when 'cb' then 'Call back' when 'prop' then 'Send proposal' when 'won' then 'Won'
                   when 'no' then 'Not interested' when 'bad' then 'Wrong number' when 'na' then 'No answer' else null end;
  if label is null then raise exception 'Pick how it went'; end if;

  new_status := case oc when 'meet' then 'meeting' when 'prop' then 'proposal_sent' when 'won' then 'won' when 'no' then 'lost'
                        when 'cb' then case when l.status in ('new', 'contacted', 'no_reply') then 'replied' else l.status end
                        when 'na' then case when l.status = 'new' then 'contacted' else l.status end
                        else l.status end;
  if oc = 'bad' then
    update leads set meta = meta || jsonb_build_object('bad_phone', coalesce(phone, whatsapp)), phone = null, whatsapp = null where id = l.id;
    update outreach set wa_to = null, wa_pending_step = null where lead_id = l.id and state = 'active';
  elsif oc = 'na' then
    update leads set status = new_status where id = l.id;          -- nobody picked up: follow-ups keep going
  else
    update leads set status = new_status where id = l.id;
    -- you have talked: automatic follow-ups stop
    update outreach set state = case when state = 'active' then 'replied' else state end, next_step_at = null, wa_pending_step = null,
                        replied_at = coalesce(replied_at, now()), replied_via = coalesce(replied_via, via)
    where lead_id = l.id and state = 'active';
  end if;
  update leads set last_touch_at = now(), notes = case when note is null then notes else concat_ws(E'\n', notes, to_char(now() at time zone 'Asia/Kolkata', 'DD Mon') || ': ' || note) end,
                   next_followup_at = case when oc in ('won', 'no') then null else next_followup_at end
  where id = l.id;
  insert into lead_events (lead_id, type, detail, data)
  values (l.id, 'call', case via when 'visit' then 'Visit: ' when 'whatsapp' then 'WhatsApp: ' else 'Call: ' end || label
                        || coalesce(' · took ' || took, '') || coalesce(' · ' || note, ''),
          jsonb_build_object('outcome', oc, 'took', p->'took', 'via', via));
  if oc = 'prop' and at is null then at := (((now() at time zone 'Asia/Kolkata')::date + 2) + time '11:00') at time zone 'Asia/Kolkata'; end if;
  if at is not null and oc in ('meet', 'cb', 'prop', 'na') then
    perform set_reminder(l.id, at, case oc when 'meet' then 'Meeting with ' when 'cb' then 'Call back ' when 'na' then 'Try again: ' else 'Nudge about the proposal: ' end || l.name);
  end if;
  return new_status::text;
end $$;
grant execute on function log_call(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 3. WhatsApp: you came back and the message did not go
-- ---------------------------------------------------------------------
create or replace function wa_not_sent(p_lead uuid) returns text
language plpgsql security invoker as $$
declare g outreach_log; o outreach;
begin
  select g2.* into g from outreach_log g2 join outreach o2 on o2.id = g2.outreach_id
  where o2.lead_id = p_lead and g2.channel = 'whatsapp' and g2.status = 'sent' and g2.created_at > now() - interval '3 hours'
  order by g2.id desc limit 1;
  if g.id is null then return 'nothing'; end if;
  delete from outreach_log where id = g.id;
  select * into o from outreach where id = g.outreach_id;
  if g.step > 0 and o.state = 'active' then
    update outreach set wa_pending_step = g.step, updated_at = now() where id = o.id;   -- back on Today for one tap
  end if;
  insert into lead_events (lead_id, type, detail) values (p_lead, 'you', 'WhatsApp message was not sent');
  return case when g.step > 0 then 'followup' else 'first' end;
end $$;
grant execute on function wa_not_sent(uuid) to authenticated;

-- they replied on WhatsApp (you tell the app when you come back)
create or replace function wa_replied(p_lead uuid, p_note text default null) returns void
language plpgsql security invoker as $$
declare o outreach;
begin
  select * into o from outreach where lead_id = p_lead order by created_at desc limit 1;
  if o.id is not null and o.state in ('active', 'no_reply') then
    perform mark_replied(o.id, 'whatsapp', p_note);
  else
    update leads set status = case when status_rank(status) < status_rank('replied') or status = 'no_reply' then 'replied' else status end,
                     next_followup_at = coalesce(next_followup_at, now())
    where id = p_lead;
    insert into lead_events (lead_id, type, detail) values (p_lead, 'reply', 'Replied on WhatsApp' || coalesce(': “' || left(p_note, 140) || '”', ''));
  end if;
end $$;
grant execute on function wa_replied(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Visits
-- ---------------------------------------------------------------------
-- the area of a lead, from its address: the part just before the city ("Civil Lines")
create or replace function lead_area(p_address text, p_city text) returns text
language sql immutable as $$
  select coalesce((
    select initcap(trim(x)) from unnest(string_to_array(coalesce(p_address, ''), ',')) with ordinality as t(x, i)
    where trim(x) <> ''
      and lower(trim(x)) <> lower(coalesce(p_city, ''))
      and lower(trim(x)) not in ('india', 'uttar pradesh', 'up', 'allahabad', 'prayagraj')
      and trim(x) !~ '^\d[\d\s-]*$'
      and trim(x) !~* '(uttar pradesh|^up\s*\d|\d{6})'
      and i > 1
    order by i desc limit 1), 'Other areas')
$$;

create table if not exists visits (
  id          bigserial primary key,
  lead_id     uuid not null references leads(id) on delete cascade,
  plan_date   date not null,
  state       text not null default 'planned' check (state in ('planned', 'visited', 'closed', 'skipped')),
  outcome     text,                   -- same as calls: meet | cb | prop | won | no | na (closed = not there / shut)
  note        text,
  visited_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists visits_one_open on visits (lead_id) where state = 'planned';
create index if not exists visits_date_idx on visits (plan_date);
alter table visits enable row level security;
drop policy if exists owner_all on visits;
create policy owner_all on visits for all to authenticated using (true) with check (true);
grant select, insert, update, delete on visits to authenticated;
grant all on visits to service_role;
grant usage, select on sequence visits_id_seq to authenticated, service_role;

-- leads worth a visit in one city, grouped by area (best first)
create or replace function visit_candidates(p_city text default 'Prayagraj', p_biz text default 'all') returns jsonb
language sql stable security invoker as $$
  with c as (
    select l.id, l.name, l.category, l.address, l.lat, l.lng, l.score, l.status, l.brand, l.segment,
           coalesce(l.phone, l.whatsapp) as phone, l.good_fit_at, lead_area(l.address, l.city) as area,
           (select max(e.created_at) from lead_events e where e.lead_id = l.id and e.type = 'call' and e.data->>'via' = 'visit') as last_visit
    from leads l
    where not l.is_hidden and l.kind = 'prospect' and lower(l.city) = lower(p_city)
      and l.status in ('new', 'contacted', 'no_reply', 'replied')
      and coalesce(l.business_status, 'OPERATIONAL') = 'OPERATIONAL'
      and l.address is not null
      and in_business(l, p_biz)
      and not exists (select 1 from visits v where v.lead_id = l.id and v.state = 'planned')
      and l.not_fit_reason is null
  )
  select coalesce(jsonb_agg(jsonb_build_object('area', area, 'count', n, 'leads', leads) order by n desc, area), '[]')
  from (
    select area, count(*) as n,
           (jsonb_agg(jsonb_build_object('id', id, 'name', name, 'category', category, 'address', address, 'lat', lat, 'lng', lng,
                     'score', score, 'status', status, 'brand', brand, 'segment', segment, 'phone', phone,
                     'good_fit', good_fit_at is not null, 'last_visit', last_visit)
                     order by (good_fit_at is not null) desc, (status = 'replied') desc, score desc nulls last, name))
             as leads
    from c where last_visit is null or last_visit < now() - interval '60 days'
    group by area
  ) g
$$;
grant execute on function visit_candidates(text, text) to authenticated;

create or replace function plan_visits(p_ids jsonb, p_date date) returns int
language plpgsql security invoker as $$
declare n int;
begin
  if p_date < (now() at time zone 'Asia/Kolkata')::date then raise exception 'Pick today or a later day'; end if;
  insert into visits (lead_id, plan_date)
  select (x)::uuid, p_date from jsonb_array_elements_text(p_ids) x
  on conflict (lead_id) where state = 'planned' do update set plan_date = excluded.plan_date;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function plan_visits(jsonb, date) to authenticated;

create or replace function visits_upcoming() returns jsonb
language sql stable security invoker as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'lead_id', l.id, 'name', l.name, 'category', l.category, 'address', l.address, 'lat', l.lat, 'lng', l.lng,
    'area', lead_area(l.address, l.city), 'phone', coalesce(l.phone, l.whatsapp), 'brand', l.brand, 'segment', l.segment,
    'status', l.status, 'score', l.score, 'plan_date', v.plan_date, 'state', v.state, 'outcome', v.outcome, 'note', v.note, 'visited_at', v.visited_at)
    order by v.plan_date, lead_area(l.address, l.city), l.name), '[]')
  from visits v join leads l on l.id = v.lead_id
  where v.state = 'planned' or (v.visited_at > now() - interval '7 days')
$$;
grant execute on function visits_upcoming() to authenticated;

-- log a visit on the spot.  outcome: meet | cb | prop | won | no | na (not there) | closed (shut / moved)
create or replace function log_visit(p jsonb) returns text
language plpgsql security invoker as $$
declare v visits; oc text := p->>'outcome'; st text;
begin
  select * into v from visits where id = (p->>'id')::bigint;
  if v.id is null then raise exception 'Visit not found'; end if;
  if oc = 'closed' then
    update visits set state = 'closed', outcome = oc, note = nullif(trim(p->>'note'), ''), visited_at = now() where id = v.id;
    update leads set business_status = 'CLOSED_PERMANENTLY', status = 'lost', last_touch_at = now() where id = v.lead_id;
    insert into lead_events (lead_id, type, detail) values (v.lead_id, 'call', 'Visit: closed or moved');
    return 'lost';
  end if;
  st := log_call(jsonb_build_object('lead_id', v.lead_id, 'outcome', oc, 'at', p->>'at', 'note', p->>'note', 'took', p->'took', 'via', 'visit'));
  update visits set state = 'visited', outcome = oc, note = nullif(trim(p->>'note'), ''), visited_at = now() where id = v.id;
  return st;
end $$;
grant execute on function log_visit(jsonb) to authenticated;

create or replace function drop_visit(p_id bigint) returns void
language sql security invoker as $$ delete from visits where id = p_id and state = 'planned' $$;
grant execute on function drop_visit(bigint) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Quieter outreach: at most 15 emails a day (you can change it in Settings → Outreach)
-- ---------------------------------------------------------------------
insert into settings (key, value) values ('outreach', '{"daily_email_cap": 15}')
on conflict (key) do update set value = settings.value || jsonb_build_object('daily_email_cap',
  least(coalesce((settings.value->>'daily_email_cap')::int, 15), 15));

-- a bounce notice that arrived as its own email: find the sequence by the address
create or replace function outreach_bounce_by_email(p_email text) returns text
language plpgsql security invoker as $$
declare o outreach;
begin
  select * into o from outreach where lower(email_to) = lower(p_email) and email_ok order by created_at desc limit 1;
  if o.id is null then return 'unknown'; end if;
  update outreach set email_ok = false, updated_at = now() where id = o.id;
  insert into lead_events (lead_id, type, detail) values (o.lead_id, 'send_failed', 'Email bounced: the address does not work');
  update leads set email = null where id = o.lead_id and lower(email) = lower(p_email);
  return 'bounce';
end $$;
grant execute on function outreach_bounce_by_email(text) to service_role;

-- Connections & health also shows each sending account
do $$ begin
  if to_regprocedure('agent_health_base()') is null then
    alter function agent_health() rename to agent_health_base;
  end if;
end $$;
create or replace function agent_health() returns jsonb
language sql stable security invoker as $$
  select agent_health_base() || jsonb_build_object('senders', senders_overview())
$$;
grant execute on function agent_health(), agent_health_base() to authenticated;

-- a lead's "Today" items also include visits planned for today
create or replace function visits_today() returns int
language sql stable security invoker as $$
  select count(*)::int from visits where state = 'planned' and plan_date <= (now() at time zone 'Asia/Kolkata')::date
$$;
grant execute on function visits_today() to authenticated;

-- you messaged them yourself on WhatsApp (outside a planned sequence)
create or replace function note_wa_message(p_lead uuid) returns void
language plpgsql security invoker as $$
begin
  update leads set status = case when status = 'new' then 'contacted' else status end,
                   last_touch_at = now(),
                   next_followup_at = case when next_followup_at is null or next_followup_at < now() then now() + interval '3 days' else next_followup_at end
  where id = p_lead;
  insert into lead_events (lead_id, type, detail) values (p_lead, 'you', 'Messaged on WhatsApp');
end $$;
grant execute on function note_wa_message(uuid) to authenticated;
