begin;

create table public.creator_affiliate_programs (
  creator_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  program_name text not null default 'Creator affiliate program' check (char_length(program_name) between 1 and 120),
  default_rate_type text not null default 'percent' check (default_rate_type in ('percent','fixed')),
  default_rate_value bigint not null default 1000 check (default_rate_value between 0 and 100000000),
  check (default_rate_type <> 'percent' or default_rate_value <= 10000),
  attribution_days integer not null default 30 check (attribution_days between 1 and 365),
  minimum_payout_minor bigint not null default 10000 check (minimum_payout_minor >= 0),
  terms text not null default '' check (char_length(terms) <= 12000),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.creator_affiliates (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  affiliate_user_id uuid references auth.users(id) on delete set null,
  invite_email text not null check (char_length(invite_email) <= 320),
  invite_token_hash text not null unique check (invite_token_hash ~ '^[a-f0-9]{64}$'),
  invite_expires_at timestamptz not null default (now() + interval '7 days'),
  status text not null default 'invited' check (status in ('invited','pending','approved','rejected','suspended','removed')),
  rate_type text check (rate_type in ('percent','fixed')),
  rate_value bigint check (rate_value between 0 and 100000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (creator_id, affiliate_user_id),
  unique (id, creator_id),
  check ((rate_type is null) = (rate_value is null)),
  check (rate_type <> 'percent' or rate_value <= 10000),
  check (affiliate_user_id is null or affiliate_user_id <> creator_id)
);
create index creator_affiliates_creator_status_idx on public.creator_affiliates(creator_id, status, created_at desc);
create index creator_affiliates_user_idx on public.creator_affiliates(affiliate_user_id, status);
create unique index creator_affiliates_creator_email_unique on public.creator_affiliates(creator_id, lower(invite_email));

create table public.creator_affiliate_product_rates (
  creator_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  rate_type text not null check (rate_type in ('percent','fixed')),
  rate_value bigint not null check (rate_value between 0 and 100000000),
  created_at timestamptz not null default now(),
  primary key (creator_id, product_id),
  check (rate_type <> 'percent' or rate_value <= 10000)
);

create table public.creator_affiliate_links (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null,
  creator_id uuid not null,
  product_id uuid references public.products(id) on delete restrict,
  code text not null unique check (code ~ '^[A-Z0-9]{6,24}$'),
  campaign_name text check (campaign_name is null or char_length(campaign_name) <= 120),
  click_count bigint not null default 0 check (click_count >= 0),
  created_at timestamptz not null default now(),
  foreign key (affiliate_id, creator_id) references public.creator_affiliates(id, creator_id) on delete cascade,
  unique (id, creator_id)
);
create index creator_affiliate_links_owner_idx on public.creator_affiliate_links(creator_id, affiliate_id);

create table public.creator_affiliate_clicks (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null,
  creator_id uuid not null,
  clicked_at timestamptz not null default now(),
  attribution_expires_at timestamptz not null,
  foreign key (link_id, creator_id) references public.creator_affiliate_links(id, creator_id) on delete cascade,
  unique (id, creator_id)
);
create index creator_affiliate_clicks_link_time_idx on public.creator_affiliate_clicks(link_id, clicked_at desc);

alter table public.orders add column referral_click_id uuid;
alter table public.orders add constraint orders_referral_click_fk foreign key (referral_click_id) references public.creator_affiliate_clicks(id) on delete set null;
revoke update on public.orders from anon, authenticated;
grant update (status) on public.orders to authenticated;
create index orders_referral_click_idx on public.orders(referral_click_id) where referral_click_id is not null;

create table public.creator_affiliate_commissions (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  affiliate_id uuid not null,
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  rate_type text not null check (rate_type in ('percent','fixed')),
  rate_value bigint not null check (rate_value >= 0),
  amount_minor bigint not null check (amount_minor >= 0),
  status text not null default 'pending' check (status in ('pending','approved','reversed','paid','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (affiliate_id, creator_id) references public.creator_affiliates(id, creator_id) on delete restrict,
  unique (order_item_id),
  unique (id, creator_id)
);
create index creator_affiliate_commissions_creator_idx on public.creator_affiliate_commissions(creator_id, status, created_at desc);
create index creator_affiliate_commissions_affiliate_idx on public.creator_affiliate_commissions(affiliate_id, status, created_at desc);

create table public.creator_affiliate_ledger (
  id uuid primary key default gen_random_uuid(),
  commission_id uuid not null,
  creator_id uuid not null,
  affiliate_id uuid not null,
  event_type text not null check (event_type in ('created','approved','rejected','reversed','paid')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reason text check (reason is null or char_length(reason) <= 500),
  actor_user_id uuid references auth.users(id) on delete set null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  foreign key (commission_id, creator_id) references public.creator_affiliate_commissions(id, creator_id) on delete restrict
);
create index creator_affiliate_ledger_scope_idx on public.creator_affiliate_ledger(creator_id, affiliate_id, created_at desc);

create table public.creator_affiliate_payout_requests (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  affiliate_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  method_label text not null check (char_length(method_label) between 1 and 80),
  status text not null default 'requested' check (status in ('requested','approved','rejected','paid')),
  payout_reference text check (payout_reference is null or char_length(payout_reference) <= 160),
  decision_reason text check (decision_reason is null or char_length(decision_reason) <= 500),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  paid_at timestamptz,
  foreign key (affiliate_id, creator_id) references public.creator_affiliates(id, creator_id) on delete restrict,
  check ((status = 'paid') = (paid_at is not null))
);
create index creator_affiliate_payouts_creator_idx on public.creator_affiliate_payout_requests(creator_id, status, requested_at desc);
create index creator_affiliate_payouts_affiliate_idx on public.creator_affiliate_payout_requests(affiliate_id, status, requested_at desc);

create table public.creator_affiliate_payout_audit (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references public.creator_affiliate_payout_requests(id) on delete restrict,
  creator_id uuid not null references auth.users(id) on delete cascade,
  affiliate_id uuid not null,
  event_type text not null check (event_type in ('requested','approved','rejected','paid')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reason text check (reason is null or char_length(reason) <= 500),
  payout_reference text check (payout_reference is null or char_length(payout_reference) <= 160),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (affiliate_id, creator_id) references public.creator_affiliates(id, creator_id) on delete restrict
);

create or replace function public.creator_affiliate_is_creator(p_creator_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_creator_id = (select auth.uid())
    and exists (select 1 from public.creator_affiliate_programs p where p.creator_id = p_creator_id)
$$;

alter table public.creator_affiliate_programs enable row level security;
alter table public.creator_affiliates enable row level security;
alter table public.creator_affiliate_product_rates enable row level security;
alter table public.creator_affiliate_links enable row level security;
alter table public.creator_affiliate_clicks enable row level security;
alter table public.creator_affiliate_commissions enable row level security;
alter table public.creator_affiliate_ledger enable row level security;
alter table public.creator_affiliate_payout_requests enable row level security;
alter table public.creator_affiliate_payout_audit enable row level security;

revoke all on public.creator_affiliate_programs, public.creator_affiliates, public.creator_affiliate_product_rates, public.creator_affiliate_links, public.creator_affiliate_clicks, public.creator_affiliate_commissions, public.creator_affiliate_ledger, public.creator_affiliate_payout_requests, public.creator_affiliate_payout_audit from anon, authenticated;
grant select, insert, update on public.creator_affiliate_programs to authenticated;
grant select, insert on public.creator_affiliates to authenticated;
grant update (rate_type, rate_value, updated_at) on public.creator_affiliates to authenticated;
grant select, insert, update, delete on public.creator_affiliate_product_rates to authenticated;
grant select, insert on public.creator_affiliate_links to authenticated;
grant select on public.creator_affiliate_clicks, public.creator_affiliate_commissions, public.creator_affiliate_ledger, public.creator_affiliate_payout_requests, public.creator_affiliate_payout_audit to authenticated;

drop policy if exists affiliate_program_creator_all on public.creator_affiliate_programs;
create policy affiliate_program_creator_all on public.creator_affiliate_programs for all to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists affiliates_creator_select on public.creator_affiliates;
create policy affiliates_creator_select on public.creator_affiliates for select to authenticated using (creator_id = (select auth.uid()));
drop policy if exists affiliates_self_select on public.creator_affiliates;
create policy affiliates_self_select on public.creator_affiliates for select to authenticated using (affiliate_user_id = (select auth.uid()));
drop policy if exists affiliates_creator_mutate on public.creator_affiliates;
drop policy if exists affiliates_creator_insert on public.creator_affiliates;
create policy affiliates_creator_insert on public.creator_affiliates for insert to authenticated with check (creator_id = (select auth.uid()) and affiliate_user_id is null and status = 'invited');
drop policy if exists affiliates_creator_rate_update on public.creator_affiliates;
create policy affiliates_creator_rate_update on public.creator_affiliates for update to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists affiliate_rates_creator_all on public.creator_affiliate_product_rates;
create policy affiliate_rates_creator_all on public.creator_affiliate_product_rates for all to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists affiliate_links_scoped_read on public.creator_affiliate_links;
create policy affiliate_links_scoped_read on public.creator_affiliate_links for select to authenticated using (creator_id = (select auth.uid()) or exists (select 1 from public.creator_affiliates a where a.id = affiliate_id and a.affiliate_user_id = (select auth.uid()) and a.status = 'approved'));
drop policy if exists affiliate_links_creator_mutate on public.creator_affiliate_links;
create policy affiliate_links_creator_mutate on public.creator_affiliate_links for all to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists affiliate_clicks_scoped_read on public.creator_affiliate_clicks;
create policy affiliate_clicks_scoped_read on public.creator_affiliate_clicks for select to authenticated using (creator_id = (select auth.uid()) or exists (select 1 from public.creator_affiliate_links l join public.creator_affiliates a on a.id = l.affiliate_id where l.id = link_id and a.affiliate_user_id = (select auth.uid()) and a.status = 'approved'));
drop policy if exists affiliate_commissions_scoped_read on public.creator_affiliate_commissions;
create policy affiliate_commissions_scoped_read on public.creator_affiliate_commissions for select to authenticated using (creator_id = (select auth.uid()) or exists (select 1 from public.creator_affiliates a where a.id = affiliate_id and a.affiliate_user_id = (select auth.uid()) and a.status = 'approved'));
drop policy if exists affiliate_ledger_scoped_read on public.creator_affiliate_ledger;
create policy affiliate_ledger_scoped_read on public.creator_affiliate_ledger for select to authenticated using (creator_id = (select auth.uid()) or exists (select 1 from public.creator_affiliates a where a.id = affiliate_id and a.affiliate_user_id = (select auth.uid()) and a.status = 'approved'));
drop policy if exists affiliate_payouts_scoped_read on public.creator_affiliate_payout_requests;
create policy affiliate_payouts_scoped_read on public.creator_affiliate_payout_requests for select to authenticated using (creator_id = (select auth.uid()) or exists (select 1 from public.creator_affiliates a where a.id = affiliate_id and a.affiliate_user_id = (select auth.uid()) and a.status = 'approved'));
drop policy if exists affiliate_payout_audit_scoped_read on public.creator_affiliate_payout_audit;
create policy affiliate_payout_audit_scoped_read on public.creator_affiliate_payout_audit for select to authenticated using (creator_id = (select auth.uid()) or exists (select 1 from public.creator_affiliates a where a.id = affiliate_id and a.affiliate_user_id = (select auth.uid()) and a.status = 'approved'));

create or replace function public.record_creator_affiliate_click(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_click_id uuid;
begin
  if p_code is null or p_code !~ '^[A-Z0-9]{6,24}$' then return null; end if;
  insert into public.creator_affiliate_clicks(link_id, creator_id, attribution_expires_at)
    select l.id, l.creator_id, now() + pg_catalog.make_interval(days => p.attribution_days)
    from public.creator_affiliate_links l
    join public.creator_affiliates a on a.id = l.affiliate_id and a.creator_id = l.creator_id and a.status = 'approved'
    join public.creator_affiliate_programs p on p.creator_id = l.creator_id and p.enabled
    left join public.products pr on pr.id = l.product_id
    left join public.stores s on s.id = pr.store_id
    where l.code = p_code and (l.product_id is null or (pr.status = 'published' and s.user_id = l.creator_id))
    returning id into v_click_id;
  if v_click_id is not null then
    update public.creator_affiliate_links l set click_count = l.click_count + 1
      where l.id = (select c.link_id from public.creator_affiliate_clicks c where c.id = v_click_id);
  end if;
  return v_click_id;
end;
$$;

create or replace function public.reconcile_creator_affiliate_order(p_order_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_link public.creator_affiliate_links%rowtype;
  v_affiliate public.creator_affiliates%rowtype;
  v_program public.creator_affiliate_programs%rowtype;
  v_item record;
  v_rate_type text;
  v_rate_value bigint;
  v_amount bigint;
  v_id uuid;
  v_count integer := 0;
begin
  if auth.uid() is null or p_order_id is null then raise exception 'order_unavailable'; end if;
  select o.* into v_order from public.orders o join public.stores s on s.id = o.store_id
    where o.id = p_order_id and s.user_id = auth.uid() for update of o;
  if not found then raise exception 'order_unavailable'; end if;

  if v_order.status = 'cancelled' then
    update public.creator_affiliate_commissions c set status = 'reversed', updated_at = now()
      where c.order_id = v_order.id and c.status in ('pending','approved');
    get diagnostics v_count = row_count;
    insert into public.creator_affiliate_ledger(commission_id, creator_id, affiliate_id, event_type, amount_minor, currency, reason, actor_user_id, idempotency_key)
      select c.id, c.creator_id, c.affiliate_id, 'reversed', c.amount_minor, c.currency, 'Order cancelled', auth.uid(), 'reverse:' || c.id::text
      from public.creator_affiliate_commissions c where c.order_id = v_order.id and c.status = 'reversed'
      on conflict (idempotency_key) do nothing;
    return v_count;
  end if;
  if v_order.status <> 'fulfilled' or v_order.referral_click_id is null then return 0; end if;
  if not exists (
    select 1 from public.payments pay where pay.order_id = v_order.id and pay.provider = 'razorpay'
      and pay.status = 'captured' and pay.provider_payment_id is not null and pay.captured_at is not null
      and pay.amount_minor = v_order.total_minor and pay.currency = v_order.currency
  ) then return 0; end if;

  select l.* into v_link from public.creator_affiliate_clicks cl
    join public.creator_affiliate_links l on l.id = cl.link_id and l.creator_id = cl.creator_id
    where cl.id = v_order.referral_click_id and cl.creator_id = (select s.user_id from public.stores s where s.id = v_order.store_id)
      and cl.clicked_at <= v_order.created_at and cl.attribution_expires_at >= v_order.created_at;
  if not found then return 0; end if;
  select a.* into v_affiliate from public.creator_affiliates a where a.id = v_link.affiliate_id and a.creator_id = v_link.creator_id and a.status = 'approved';
  if not found then return 0; end if;
  select p.* into v_program from public.creator_affiliate_programs p where p.creator_id = v_link.creator_id and p.enabled;
  if not found then return 0; end if;
  if exists (select 1 from auth.users u where u.id in (v_affiliate.affiliate_user_id, v_link.creator_id) and lower(u.email) = lower(coalesce(v_order.customer_email,''))) then return 0; end if;

  for v_item in
    select i.id, i.product_id, i.line_total_minor, i.quantity from public.order_items i
    join public.products p on p.id = i.product_id
    where i.order_id = v_order.id and p.store_id = v_order.store_id and (v_link.product_id is null or i.product_id = v_link.product_id)
  loop
    if v_affiliate.rate_type is not null then
      v_rate_type := v_affiliate.rate_type; v_rate_value := v_affiliate.rate_value;
    else
      select r.rate_type, r.rate_value into v_rate_type, v_rate_value from public.creator_affiliate_product_rates r
        where r.creator_id = v_link.creator_id and r.product_id = v_item.product_id;
      if not found then v_rate_type := v_program.default_rate_type; v_rate_value := v_program.default_rate_value; end if;
    end if;
    if v_rate_type = 'percent' then v_amount := floor(v_item.line_total_minor::numeric * v_rate_value::numeric / 10000)::bigint;
    else v_amount := least(v_rate_value::numeric * v_item.quantity::numeric, v_item.line_total_minor::numeric)::bigint; end if;
    insert into public.creator_affiliate_commissions(creator_id, affiliate_id, order_id, order_item_id, product_id, currency, rate_type, rate_value, amount_minor)
      values (v_link.creator_id, v_affiliate.id, v_order.id, v_item.id, v_item.product_id, v_order.currency, v_rate_type, v_rate_value, v_amount)
      on conflict (order_item_id) do nothing returning id into v_id;
    if v_id is not null then
      insert into public.creator_affiliate_ledger(commission_id, creator_id, affiliate_id, event_type, amount_minor, currency, actor_user_id, idempotency_key)
      values (v_id, v_link.creator_id, v_affiliate.id, 'created', v_amount, v_order.currency, auth.uid(), 'created:' || v_id::text)
      on conflict (idempotency_key) do nothing;
      v_count := v_count + 1;
    end if;
    v_id := null;
  end loop;
  return v_count;
end;
$$;

create or replace function public.review_creator_affiliate_membership(p_affiliate_id uuid, p_decision text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_affiliate public.creator_affiliates%rowtype;
begin
  if auth.uid() is null or p_decision not in ('approved','rejected','suspended','removed') then raise exception 'invalid_affiliate_decision'; end if;
  select a.* into v_affiliate from public.creator_affiliates a where a.id = p_affiliate_id and a.creator_id = auth.uid() for update;
  if not found or not (
    (v_affiliate.status = 'pending' and p_decision in ('approved','rejected','removed')) or
    (v_affiliate.status = 'invited' and p_decision = 'removed') or
    (v_affiliate.status = 'approved' and p_decision in ('suspended','removed')) or
    (v_affiliate.status = 'suspended' and p_decision in ('approved','removed')) or
    (v_affiliate.status = 'rejected' and p_decision = 'removed')
  ) then raise exception 'affiliate_transition_unavailable'; end if;
  update public.creator_affiliates set status = p_decision, updated_at = now() where id = p_affiliate_id;
end;
$$;

create or replace function public.accept_creator_affiliate_invite(p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_affiliate_id uuid;
begin
  if v_user_id is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'invite_unavailable'; end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_user_id;
  update public.creator_affiliates a set affiliate_user_id = v_user_id, status = 'pending', updated_at = now()
    where a.invite_token_hash = p_token_hash and a.affiliate_user_id is null and a.status = 'invited' and a.invite_expires_at > now() and lower(a.invite_email) = v_email
    returning a.id into v_affiliate_id;
  if v_affiliate_id is null then raise exception 'invite_unavailable'; end if;
  return v_affiliate_id;
end;
$$;

create or replace function public.review_creator_affiliate_commission(p_commission_id uuid, p_decision text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_commission public.creator_affiliate_commissions%rowtype;
begin
  if auth.uid() is null or p_decision not in ('approved','rejected') or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then raise exception 'invalid_review'; end if;
  select c.* into v_commission from public.creator_affiliate_commissions c where c.id = p_commission_id and c.creator_id = auth.uid() for update;
  if not found or v_commission.status <> 'pending' then raise exception 'commission_unavailable'; end if;
  update public.creator_affiliate_commissions set status = p_decision, updated_at = now() where id = p_commission_id;
  insert into public.creator_affiliate_ledger(commission_id, creator_id, affiliate_id, event_type, amount_minor, currency, reason, actor_user_id, idempotency_key)
    values (v_commission.id, v_commission.creator_id, v_commission.affiliate_id, p_decision, v_commission.amount_minor, v_commission.currency, trim(p_reason), auth.uid(), p_decision || ':' || v_commission.id::text)
    on conflict (idempotency_key) do nothing;
end;
$$;

create or replace function public.request_creator_affiliate_payout(p_affiliate_id uuid, p_amount_minor bigint, p_method_label text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_member public.creator_affiliates%rowtype;
  v_program public.creator_affiliate_programs%rowtype;
  v_available bigint;
  v_payout_id uuid;
begin
  if v_user_id is null or p_amount_minor is null or p_amount_minor <= 0 or p_method_label is null or char_length(trim(p_method_label)) not between 1 and 80 then raise exception 'invalid_payout_request'; end if;
  select a.* into v_member from public.creator_affiliates a where a.id = p_affiliate_id and a.affiliate_user_id = v_user_id and a.status = 'approved' for update;
  if not found then raise exception 'affiliate_unavailable'; end if;
  select p.* into v_program from public.creator_affiliate_programs p where p.creator_id = v_member.creator_id and p.enabled;
  if not found then raise exception 'program_unavailable'; end if;
  select coalesce(sum(c.amount_minor),0) - coalesce((select sum(r.amount_minor) from public.creator_affiliate_payout_requests r where r.affiliate_id = v_member.id and r.status in ('requested','approved','paid')),0)
    into v_available from public.creator_affiliate_commissions c where c.affiliate_id = v_member.id and c.status = 'approved' and c.currency = v_program.currency;
  if p_amount_minor < v_program.minimum_payout_minor or p_amount_minor > v_available then raise exception 'payout_amount_unavailable'; end if;
  insert into public.creator_affiliate_payout_requests(creator_id, affiliate_id, amount_minor, currency, method_label)
    values (v_member.creator_id, v_member.id, p_amount_minor, v_program.currency, trim(p_method_label)) returning id into v_payout_id;
  insert into public.creator_affiliate_payout_audit(payout_id, creator_id, affiliate_id, event_type, amount_minor, currency, actor_user_id)
    values (v_payout_id, v_member.creator_id, v_member.id, 'requested', p_amount_minor, v_program.currency, v_user_id);
  return v_payout_id;
end;
$$;

create or replace function public.review_creator_affiliate_payout(p_payout_id uuid, p_decision text, p_reason text default null, p_reference text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_payout public.creator_affiliate_payout_requests%rowtype;
begin
  if auth.uid() is null or p_decision not in ('approved','rejected','paid') then raise exception 'invalid_payout_decision'; end if;
  if p_decision = 'rejected' and (p_reason is null or char_length(trim(p_reason)) not between 1 and 500) then raise exception 'reason_required'; end if;
  if p_decision = 'paid' and (p_reference is null or char_length(trim(p_reference)) not between 1 and 160) then raise exception 'reference_required'; end if;
  select r.* into v_payout from public.creator_affiliate_payout_requests r where r.id = p_payout_id and r.creator_id = auth.uid() for update;
  if not found or not ((v_payout.status = 'requested' and p_decision in ('approved','rejected')) or (v_payout.status = 'approved' and p_decision = 'paid')) then raise exception 'payout_unavailable'; end if;
  update public.creator_affiliate_payout_requests set status = p_decision, decision_reason = nullif(trim(coalesce(p_reason,'')),''), payout_reference = nullif(trim(coalesce(p_reference,'')),''), decided_at = now(), paid_at = case when p_decision = 'paid' then now() else null end where id = p_payout_id;
  insert into public.creator_affiliate_payout_audit(payout_id, creator_id, affiliate_id, event_type, amount_minor, currency, reason, payout_reference, actor_user_id)
    values (v_payout.id, v_payout.creator_id, v_payout.affiliate_id, p_decision, v_payout.amount_minor, v_payout.currency, nullif(trim(coalesce(p_reason,'')),''), nullif(trim(coalesce(p_reference,'')),''), auth.uid());
end;
$$;

revoke all on function public.record_creator_affiliate_click(text) from public;
grant execute on function public.record_creator_affiliate_click(text) to anon, authenticated;
revoke all on function public.review_creator_affiliate_membership(uuid, text) from public, anon;
grant execute on function public.review_creator_affiliate_membership(uuid, text) to authenticated;
revoke all on function public.accept_creator_affiliate_invite(text) from public, anon;
grant execute on function public.accept_creator_affiliate_invite(text) to authenticated;
revoke all on function public.review_creator_affiliate_commission(uuid, text, text) from public, anon;
grant execute on function public.review_creator_affiliate_commission(uuid, text, text) to authenticated;
revoke all on function public.request_creator_affiliate_payout(uuid, bigint, text) from public, anon;
grant execute on function public.request_creator_affiliate_payout(uuid, bigint, text) to authenticated;
revoke all on function public.review_creator_affiliate_payout(uuid, text, text, text) from public, anon;
grant execute on function public.review_creator_affiliate_payout(uuid, text, text, text) to authenticated;

revoke all on function public.reconcile_creator_affiliate_order(uuid) from public, anon;
grant execute on function public.reconcile_creator_affiliate_order(uuid) to authenticated;
revoke all on function public.creator_affiliate_is_creator(uuid) from public, anon;
grant execute on function public.creator_affiliate_is_creator(uuid) to authenticated;


commit;
