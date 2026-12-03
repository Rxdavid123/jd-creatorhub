begin;

create table public.creator_membership_plans (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 2000),
  benefits text[] not null default '{}'::text[] check (cardinality(benefits) <= 10),
  price_minor bigint not null default 0 check (price_minor between 0 and 9999999999),
  currency text not null default 'INR' check (currency = 'INR'),
  billing_interval text not null default 'monthly' check (billing_interval in ('monthly', 'yearly')),
  status text not null default 'draft' check (status in ('draft', 'published', 'unpublished')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);

create table public.creator_memberships (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null,
  store_id uuid not null,
  member_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('active', 'expired', 'cancelled', 'pending')),
  starts_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_memberships_plan_store_fkey
    foreign key (plan_id, store_id)
    references public.creator_membership_plans(id, store_id)
    on delete cascade,
  constraint creator_memberships_expiry_check
    check (expires_at is null or starts_at is null or expires_at > starts_at)
);

create index creator_membership_plans_store_status_idx
  on public.creator_membership_plans (store_id, status, price_minor);
create index creator_memberships_store_status_created_idx
  on public.creator_memberships (store_id, status, created_at desc);
create index creator_memberships_member_created_idx
  on public.creator_memberships (member_user_id, created_at desc);
create unique index creator_memberships_one_open_enrollment_idx
  on public.creator_memberships (plan_id, member_user_id)
  where status in ('active', 'pending');

alter table public.creator_membership_plans enable row level security;
alter table public.creator_memberships enable row level security;

revoke all on public.creator_membership_plans from public, anon, authenticated;
revoke all on public.creator_memberships from public, anon, authenticated;
grant select on public.creator_membership_plans to anon, authenticated;
grant insert, update on public.creator_membership_plans to authenticated;
grant select on public.creator_memberships to authenticated;
grant update (status) on public.creator_memberships to authenticated;

create policy creator_membership_plans_public_read
  on public.creator_membership_plans for select to anon, authenticated
  using (
    status = 'published'
    and exists (
      select 1 from public.stores s
      where s.id = creator_membership_plans.store_id
        and s.is_published = true
    )
  );

create policy creator_membership_plans_owner_read
  on public.creator_membership_plans for select to authenticated
  using (
    exists (
      select 1 from public.stores s
      where s.id = creator_membership_plans.store_id
        and s.user_id = (select auth.uid())
    )
  );

create policy creator_membership_plans_owner_insert
  on public.creator_membership_plans for insert to authenticated
  with check (
    exists (
      select 1 from public.stores s
      where s.id = creator_membership_plans.store_id
        and s.user_id = (select auth.uid())
    )
  );

create policy creator_membership_plans_owner_update
  on public.creator_membership_plans for update to authenticated
  using (
    exists (
      select 1 from public.stores s
      where s.id = creator_membership_plans.store_id
        and s.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.stores s
      where s.id = creator_membership_plans.store_id
        and s.user_id = (select auth.uid())
    )
  );

create policy creator_memberships_member_or_creator_read
  on public.creator_memberships for select to authenticated
  using (
    member_user_id = (select auth.uid())
    or exists (
      select 1 from public.stores s
      where s.id = creator_memberships.store_id
        and s.user_id = (select auth.uid())
    )
  );

create policy creator_memberships_member_cancel
  on public.creator_memberships for update to authenticated
  using (
    member_user_id = (select auth.uid())
    and status in ('active', 'pending')
  )
  with check (
    member_user_id = (select auth.uid())
    and status = 'cancelled'
  );

create or replace function public.set_creator_membership_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create trigger creator_membership_plans_set_updated_at
  before update on public.creator_membership_plans
  for each row execute function public.set_creator_membership_updated_at();
create trigger creator_memberships_set_updated_at
  before update on public.creator_memberships
  for each row execute function public.set_creator_membership_updated_at();
revoke all on function public.set_creator_membership_updated_at() from public, anon, authenticated;

create or replace function public.create_creator_membership_enrollment(p_plan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  plan_row public.creator_membership_plans%rowtype;
  creator_id uuid;
  store_is_published boolean;
  membership_status text;
  membership_starts_at timestamptz;
  membership_expires_at timestamptz;
  membership_id uuid;
  current_time_value timestamptz := pg_catalog.now();
begin
  if actor_id is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_plan_id is null then
    raise exception 'plan_unavailable' using errcode = '22023';
  end if;

  select p.* into plan_row
  from public.creator_membership_plans p
  where p.id = p_plan_id and p.status = 'published'
  for share;
  if not found then
    raise exception 'plan_unavailable' using errcode = '22023';
  end if;

  select s.user_id, s.is_published into creator_id, store_is_published
  from public.stores s
  where s.id = plan_row.store_id
  for share;
  if not found or store_is_published is distinct from true then
    raise exception 'plan_unavailable' using errcode = '22023';
  end if;
  if creator_id = actor_id then
    raise exception 'creator_cannot_join_own_plan' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(actor_id::text || p_plan_id::text, 0)
  );

  update public.creator_memberships
  set status = 'expired', updated_at = current_time_value
  where plan_id = p_plan_id
    and member_user_id = actor_id
    and status = 'active'
    and expires_at is not null
    and expires_at <= current_time_value;

  if exists (
    select 1 from public.creator_memberships m
    where m.plan_id = p_plan_id
      and m.member_user_id = actor_id
      and m.status in ('active', 'pending')
  ) then
    raise exception 'membership_already_exists' using errcode = '23505';
  end if;

  if plan_row.price_minor = 0 then
    membership_status := 'active';
    membership_starts_at := current_time_value;
    membership_expires_at := current_time_value + case plan_row.billing_interval
      when 'monthly' then pg_catalog.make_interval(months => 1)
      else pg_catalog.make_interval(years => 1)
    end;
  else
    membership_status := 'pending';
    membership_starts_at := null;
    membership_expires_at := null;
  end if;

  insert into public.creator_memberships (
    plan_id, store_id, member_user_id, status, starts_at, expires_at
  ) values (
    plan_row.id, plan_row.store_id, actor_id, membership_status,
    membership_starts_at, membership_expires_at
  ) returning id into membership_id;

  return pg_catalog.jsonb_build_object(
    'id', membership_id,
    'plan_id', plan_row.id,
    'store_id', plan_row.store_id,
    'status', membership_status,
    'starts_at', membership_starts_at,
    'expires_at', membership_expires_at
  );
end;
$$;
revoke all on function public.create_creator_membership_enrollment(uuid) from public, anon;
grant execute on function public.create_creator_membership_enrollment(uuid) to authenticated;

create or replace function public.has_active_creator_membership(p_store_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.creator_memberships m
    where m.store_id = p_store_id
      and m.member_user_id = (select auth.uid())
      and m.status = 'active'
      and (m.expires_at is null or m.expires_at > pg_catalog.now())
  );
$$;
revoke all on function public.has_active_creator_membership(uuid) from public, anon;
grant execute on function public.has_active_creator_membership(uuid) to authenticated;

commit;
