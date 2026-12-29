begin;

create table public.creator_marketplace_profiles (
  creator_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 100),
  username text not null unique check (username ~ '^[a-zA-Z0-9_-]{2,40}$'),
  bio text not null default '' check (char_length(bio) <= 3000),
  location text check (location is null or char_length(location) <= 120),
  categories text[] not null default '{}',
  skills text[] not null default '{}',
  services text[] not null default '{}',
  interests text[] not null default '{}',
  portfolio_urls text[] not null default '{}',
  social_links jsonb not null default '{}'::jsonb check (jsonb_typeof(social_links) = 'object'),
  availability text not null default 'open' check (availability in ('open','limited','unavailable')),
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  check (cardinality(categories) <= 20 and cardinality(skills) <= 40 and cardinality(services) <= 20 and cardinality(interests) <= 20 and cardinality(portfolio_urls) <= 20)
);
create index creator_marketplace_profiles_public_idx on public.creator_marketplace_profiles (updated_at desc) where is_public;
create index creator_marketplace_profiles_location_idx on public.creator_marketplace_profiles (location) where is_public;
create index creator_marketplace_profiles_categories_idx on public.creator_marketplace_profiles using gin (categories) where is_public;
create index creator_marketplace_profiles_skills_idx on public.creator_marketplace_profiles using gin (skills) where is_public;
alter table public.creator_marketplace_profiles enable row level security;
grant select, insert, update, delete on public.creator_marketplace_profiles to authenticated;
grant select on public.creator_marketplace_profiles to anon;
create policy marketplace_profile_public_read on public.creator_marketplace_profiles for select to anon, authenticated using (is_public or creator_id = (select auth.uid()));
create policy marketplace_profile_owner_insert on public.creator_marketplace_profiles for insert to authenticated with check (creator_id = (select auth.uid()));
create policy marketplace_profile_owner_update on public.creator_marketplace_profiles for update to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
create policy marketplace_profile_owner_delete on public.creator_marketplace_profiles for delete to authenticated using (creator_id = (select auth.uid()));
grant update (is_public) on public.creator_marketplace_profiles to authenticated;
create policy marketplace_profile_admin_read on public.creator_marketplace_profiles for select to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
create policy marketplace_profile_admin_moderate on public.creator_marketplace_profiles for update to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin') with check ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
create or replace function public.validate_creator_marketplace_profile()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from pg_catalog.unnest(new.categories || new.skills || new.services || new.interests) as item(value) where char_length(btrim(item.value)) not between 1 and 80) then raise exception 'invalid_profile_tags'; end if;
  if exists (select 1 from pg_catalog.unnest(new.portfolio_urls) as item(value) where char_length(item.value)>2048 or item.value !~* '^https://[^/[:space:]]+') then raise exception 'invalid_portfolio_url'; end if;
  if exists (select 1 from pg_catalog.jsonb_each(new.social_links) as item(key,value) where char_length(item.key)>40 or pg_catalog.jsonb_typeof(item.value)<>'string' or char_length(item.value #>> '{}')>2048 or item.value #>> '{}' !~* '^https://[^/[:space:]]+') then raise exception 'invalid_social_url'; end if;
  return new;
end; $$;
create trigger validate_creator_marketplace_profile before insert or update on public.creator_marketplace_profiles for each row execute function public.validate_creator_marketplace_profile();

create table public.creator_collaborations (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  collaboration_type text not null check (collaboration_type in ('cross_promotion','joint_products','content_production','marketing','business_partnership')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null check (char_length(btrim(description)) between 1 and 6000),
  objectives text not null default '' check (char_length(objectives) <= 3000),
  deadline date,
  deliverables jsonb not null default '[]'::jsonb check (jsonb_typeof(deliverables) = 'array' and jsonb_array_length(deliverables) <= 30),
  status text not null default 'requested' check (status in ('requested','accepted','rejected','active','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requester_id <> recipient_id),
  unique (id, requester_id, recipient_id)
);
create index creator_collaborations_requester_idx on public.creator_collaborations (requester_id, updated_at desc);
create index creator_collaborations_recipient_idx on public.creator_collaborations (recipient_id, updated_at desc);
alter table public.creator_collaborations enable row level security;
grant select on public.creator_collaborations to authenticated;
create policy collaboration_participant_read on public.creator_collaborations for select to authenticated using ((select auth.uid()) in (requester_id, recipient_id));

create table public.creator_collaboration_events (
  id uuid primary key default gen_random_uuid(),
  collaboration_id uuid not null references public.creator_collaborations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('requested','accepted','rejected','withdrawn','started','completed','cancelled','updated')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index creator_collaboration_events_project_idx on public.creator_collaboration_events (collaboration_id, created_at);
alter table public.creator_collaboration_events enable row level security;
grant select on public.creator_collaboration_events to authenticated;
create policy collaboration_events_participant_read on public.creator_collaboration_events for select to authenticated using (exists (select 1 from public.creator_collaborations c where c.id = collaboration_id and (select auth.uid()) in (c.requester_id,c.recipient_id)));

create table public.creator_service_listings (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  category text not null check (char_length(btrim(category)) between 1 and 80),
  description text not null check (char_length(btrim(description)) between 1 and 6000),
  image_urls text[] not null default '{}' check (cardinality(image_urls) <= 10),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  starting_price_minor bigint not null check (starting_price_minor >= 0),
  delivery_days integer not null check (delivery_days between 1 and 365),
  packages jsonb not null default '[]'::jsonb check (jsonb_typeof(packages) = 'array' and jsonb_array_length(packages) <= 10 and pg_column_size(packages) <= 30000),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace function public.validate_creator_service_listing()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from pg_catalog.unnest(new.image_urls) as item(value) where char_length(item.value)>2048 or item.value !~* '^https://[^/[:space:]]+') then raise exception 'invalid_service_image_url'; end if;
  return new;
end; $$;
create trigger validate_creator_service_listing before insert or update on public.creator_service_listings for each row execute function public.validate_creator_service_listing();
create index creator_service_listings_public_idx on public.creator_service_listings (category, created_at desc) where is_published;
create index creator_service_listings_owner_idx on public.creator_service_listings (creator_id, updated_at desc);
alter table public.creator_service_listings enable row level security;
grant select, insert, update, delete on public.creator_service_listings to authenticated;
grant select on public.creator_service_listings to anon;
create policy service_listing_read on public.creator_service_listings for select to anon, authenticated using (is_published or creator_id = (select auth.uid()));
create policy service_listing_admin_read on public.creator_service_listings for select to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
create policy service_listing_owner_insert on public.creator_service_listings for insert to authenticated with check (creator_id = (select auth.uid()));
create policy service_listing_owner_update on public.creator_service_listings for update to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
create policy service_listing_owner_delete on public.creator_service_listings for delete to authenticated using (creator_id = (select auth.uid()));

create table public.creator_service_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.creator_service_listings(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  creator_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  quote_minor bigint check (quote_minor is null or quote_minor >= 0),
  quote_currency text check (quote_currency is null or quote_currency ~ '^[A-Z]{3}$'),
  status text not null default 'enquiry' check (status in ('enquiry','quoted','accepted','rejected','in_progress','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> creator_id),
  check ((quote_minor is null) = (quote_currency is null))
);
create index creator_service_requests_buyer_idx on public.creator_service_requests (buyer_id, updated_at desc);
create index creator_service_requests_creator_idx on public.creator_service_requests (creator_id, updated_at desc);
create table public.creator_service_request_events (
  id uuid primary key default gen_random_uuid(),
  service_request_id uuid not null references public.creator_service_requests(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('enquiry','quoted','accepted','rejected','cancelled','started','completed')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details)='object'),
  created_at timestamptz not null default now()
);
create index creator_service_request_events_request_idx on public.creator_service_request_events(service_request_id,created_at);
alter table public.creator_service_request_events enable row level security;
grant select on public.creator_service_request_events to authenticated;
create policy service_request_events_participant_read on public.creator_service_request_events for select to authenticated using (exists (select 1 from public.creator_service_requests r where r.id=service_request_id and (select auth.uid()) in (r.buyer_id,r.creator_id)));
alter table public.creator_service_requests enable row level security;
grant select on public.creator_service_requests to authenticated;
create policy service_request_participant_read on public.creator_service_requests for select to authenticated using ((select auth.uid()) in (buyer_id,creator_id));

create table public.creator_conversations (
  id uuid primary key default gen_random_uuid(),
  participant_a uuid not null references auth.users(id) on delete cascade,
  participant_b uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (participant_a < participant_b),
  unique (participant_a, participant_b)
);
alter table public.creator_conversations enable row level security;
grant select on public.creator_conversations to authenticated;
create policy conversation_participant_read on public.creator_conversations for select to authenticated using ((select auth.uid()) in (participant_a,participant_b));

create table public.creator_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.creator_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 6000),
  attachment_path text check (attachment_path is null or char_length(attachment_path) <= 500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index creator_messages_conversation_idx on public.creator_messages (conversation_id, created_at desc);
create index creator_messages_unread_idx on public.creator_messages (conversation_id, read_at) where read_at is null;
alter table public.creator_messages enable row level security;
revoke all on public.creator_messages from anon, authenticated;
grant select on public.creator_messages to authenticated;
grant insert (conversation_id,sender_id,body,attachment_path) on public.creator_messages to authenticated;
grant update (read_at) on public.creator_messages to authenticated;
create policy message_participant_read on public.creator_messages for select to authenticated using (exists (select 1 from public.creator_conversations c where c.id = conversation_id and (select auth.uid()) in (c.participant_a,c.participant_b)));
create policy message_sender_insert on public.creator_messages for insert to authenticated with check (sender_id = (select auth.uid()) and exists (select 1 from public.creator_conversations c where c.id = conversation_id and (select auth.uid()) in (c.participant_a,c.participant_b)));
create or replace function public.limit_creator_marketplace_messages()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_count bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.sender_id::text,0));
  select count(*) into v_count from public.creator_messages m where m.sender_id=new.sender_id and m.created_at>now()-interval '10 minutes';
  if v_count>=60 then raise exception 'message_rate_limited'; end if;
  return new;
end; $$;
create trigger limit_creator_marketplace_messages before insert on public.creator_messages for each row execute function public.limit_creator_marketplace_messages();
create or replace function public.bump_creator_conversation_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.creator_conversations set updated_at=now() where id=new.conversation_id;
  return new;
end; $$;
create trigger bump_creator_conversation_activity after insert on public.creator_messages for each row execute function public.bump_creator_conversation_activity();
create policy message_participant_update_read on public.creator_messages for update to authenticated using (exists (select 1 from public.creator_conversations c where c.id = conversation_id and (select auth.uid()) in (c.participant_a,c.participant_b))) with check (exists (select 1 from public.creator_conversations c where c.id = conversation_id and (select auth.uid()) in (c.participant_a,c.participant_b)));

create table public.creator_marketplace_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid references auth.users(id) on delete cascade,
  listing_id uuid references public.creator_service_listings(id) on delete cascade,
  review_id uuid,
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (num_nonnulls(reported_user_id,listing_id,review_id) = 1)
);
create index creator_marketplace_reports_open_idx on public.creator_marketplace_reports (status, created_at desc);
alter table public.creator_marketplace_reports enable row level security;
revoke all on public.creator_marketplace_reports from anon, authenticated;
grant select, insert (reporter_id,reported_user_id,listing_id,review_id,reason) on public.creator_marketplace_reports to authenticated;
create policy report_submit_own on public.creator_marketplace_reports for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy report_read_own on public.creator_marketplace_reports for select to authenticated using (reporter_id = (select auth.uid()));
create or replace function public.limit_creator_marketplace_reports()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_count bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.reporter_id::text,0));
  select count(*) into v_count from public.creator_marketplace_reports r where r.reporter_id=new.reporter_id and r.created_at>now()-interval '1 hour';
  if v_count>=8 then raise exception 'report_rate_limited'; end if;
  return new;
end; $$;
create trigger limit_creator_marketplace_reports before insert on public.creator_marketplace_reports for each row execute function public.limit_creator_marketplace_reports();

create table public.creator_reviews (
  id uuid primary key default gen_random_uuid(),
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  creator_id uuid not null references auth.users(id) on delete cascade,
  collaboration_id uuid references public.creator_collaborations(id) on delete restrict,
  service_request_id uuid references public.creator_service_requests(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  creator_response text check (creator_response is null or char_length(creator_response) <= 2000),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  check (reviewer_id <> creator_id),
  check (num_nonnulls(collaboration_id,service_request_id) = 1)
);
create unique index creator_reviews_collaboration_once_idx on public.creator_reviews (collaboration_id, reviewer_id) where collaboration_id is not null;
create unique index creator_reviews_service_once_idx on public.creator_reviews (service_request_id, reviewer_id) where service_request_id is not null;
create index creator_reviews_creator_idx on public.creator_reviews (creator_id, created_at desc) where not is_hidden;
alter table public.creator_reviews enable row level security;
grant select, insert on public.creator_reviews to authenticated;
grant update (creator_response) on public.creator_reviews to authenticated;
grant select on public.creator_reviews to anon;
create policy review_public_or_participant_read on public.creator_reviews for select to anon, authenticated using (not is_hidden or reviewer_id = (select auth.uid()) or creator_id = (select auth.uid()));
create policy review_owner_response on public.creator_reviews for update to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
create policy review_insert_verified_collaboration on public.creator_reviews for insert to authenticated with check (
  reviewer_id = (select auth.uid()) and creator_id <> (select auth.uid()) and
  ((collaboration_id is not null and exists (select 1 from public.creator_collaborations c where c.id = collaboration_id and c.status = 'completed' and (select auth.uid()) in (c.requester_id,c.recipient_id) and creator_id in (c.requester_id,c.recipient_id))) or
   (service_request_id is not null and exists (select 1 from public.creator_service_requests r where r.id = service_request_id and r.status = 'completed' and (select auth.uid()) = r.buyer_id and creator_id = r.creator_id)))
);

create or replace function public.creator_marketplace_create_collaboration(p_recipient uuid, p_type text, p_title text, p_description text, p_objectives text default '', p_deadline date default null, p_deliverables jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_actor uuid := auth.uid(); v_count bigint;
begin
  if v_actor is null or p_recipient is null or v_actor = p_recipient then raise exception 'invalid_participants'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text,0));
  select count(*) into v_count from public.creator_collaborations c where c.requester_id=v_actor and c.created_at>now()-interval '1 day';
  if v_count>=20 then raise exception 'request_rate_limited'; end if;
  if p_type not in ('cross_promotion','joint_products','content_production','marketing','business_partnership') or char_length(btrim(p_title)) not between 1 and 160 or char_length(btrim(p_description)) not between 1 and 6000 or char_length(coalesce(p_objectives,'')) > 3000 or jsonb_typeof(p_deliverables) <> 'array' or jsonb_array_length(p_deliverables) > 30 then raise exception 'invalid_request'; end if;
  if not exists (select 1 from public.creator_marketplace_profiles p where p.creator_id = p_recipient and p.is_public) then raise exception 'creator_unavailable'; end if;
  if exists (select 1 from public.creator_user_blocks b where (b.blocker_id=v_actor and b.blocked_id=p_recipient) or (b.blocker_id=p_recipient and b.blocked_id=v_actor)) then raise exception 'creator_unavailable'; end if;
  insert into public.creator_collaborations(requester_id,recipient_id,collaboration_type,title,description,objectives,deadline,deliverables)
  values(v_actor,p_recipient,p_type,btrim(p_title),btrim(p_description),coalesce(p_objectives,''),p_deadline,p_deliverables) returning id into v_id;
  insert into public.creator_collaboration_events(collaboration_id,actor_id,event_type) values(v_id,v_actor,'requested');
  return v_id;
end; $$;
revoke all on function public.creator_marketplace_create_collaboration(uuid,text,text,text,text,date,jsonb) from public, anon;
grant execute on function public.creator_marketplace_create_collaboration(uuid,text,text,text,text,date,jsonb) to authenticated;

create or replace function public.creator_marketplace_transition_collaboration(p_id uuid, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_row public.creator_collaborations%rowtype; v_next text; v_event text;
begin
  if v_actor is null then raise exception 'authentication_required'; end if;
  select * into v_row from public.creator_collaborations where id=p_id for update;
  if not found or v_actor not in (v_row.requester_id,v_row.recipient_id) then raise exception 'collaboration_unavailable'; end if;
  if p_action='accept' and v_actor=v_row.recipient_id and v_row.status='requested' then v_next:='accepted'; v_event:='accepted';
  elsif p_action='reject' and v_actor=v_row.recipient_id and v_row.status='requested' then v_next:='rejected'; v_event:='rejected';
  elsif p_action='withdraw' and v_actor=v_row.requester_id and v_row.status='requested' then v_next:='cancelled'; v_event:='withdrawn';
  elsif p_action='start' and v_row.status='accepted' then v_next:='active'; v_event:='started';
  elsif p_action='complete' and v_row.status='active' then v_next:='completed'; v_event:='completed';
  elsif p_action='cancel' and v_row.status in ('accepted','active') then v_next:='cancelled'; v_event:='cancelled';
  else raise exception 'invalid_transition'; end if;
  update public.creator_collaborations set status=v_next,updated_at=now() where id=p_id;
  insert into public.creator_collaboration_events(collaboration_id,actor_id,event_type) values(p_id,v_actor,v_event);
  return true;
end; $$;
revoke all on function public.creator_marketplace_transition_collaboration(uuid,text) from public, anon;
grant execute on function public.creator_marketplace_transition_collaboration(uuid,text) to authenticated;

-- Private attachments live only under a participant's own user-id directory.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('creator-private-attachments','creator-private-attachments',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;
create policy creator_attachment_select on storage.objects for select to authenticated using (
  bucket_id='creator-private-attachments' and exists (
    select 1 from public.creator_conversations c
    where c.id::text=(storage.foldername(name))[1]
      and (select auth.uid()) in (c.participant_a,c.participant_b)
      and exists (select 1 from public.creator_messages m where m.conversation_id=c.id and m.attachment_path=name)
  )
);
create policy creator_attachment_insert on storage.objects for insert to authenticated with check (
  bucket_id='creator-private-attachments' and (storage.foldername(name))[2]=(select auth.uid())::text and exists (
    select 1 from public.creator_conversations c
    where c.id::text=(storage.foldername(name))[1] and (select auth.uid()) in (c.participant_a,c.participant_b)
  )
);

create or replace function public.creator_marketplace_open_conversation(p_other uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_a uuid; v_b uuid; v_id uuid;
begin
  if v_actor is null or p_other is null or v_actor=p_other then raise exception 'invalid_participants'; end if;
  if not exists (select 1 from public.creator_marketplace_profiles p where p.creator_id=p_other and p.is_public) then raise exception 'creator_unavailable'; end if;
  if exists (select 1 from public.creator_user_blocks b where (b.blocker_id=v_actor and b.blocked_id=p_other) or (b.blocker_id=p_other and b.blocked_id=v_actor)) then raise exception 'creator_unavailable'; end if;
  v_a:=least(v_actor,p_other); v_b:=greatest(v_actor,p_other);
  insert into public.creator_conversations(participant_a,participant_b) values(v_a,v_b)
  on conflict (participant_a,participant_b) do update set updated_at=public.creator_conversations.updated_at returning id into v_id;
  return v_id;
end; $$;
revoke all on function public.creator_marketplace_open_conversation(uuid) from public, anon;
grant execute on function public.creator_marketplace_open_conversation(uuid) to authenticated;

create table public.creator_user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id,blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.creator_user_blocks enable row level security;
grant select, insert, update (blocked_id), delete on public.creator_user_blocks to authenticated;
create policy block_owner_manage on public.creator_user_blocks for all to authenticated using (blocker_id = (select auth.uid())) with check (blocker_id = (select auth.uid()));

drop policy conversation_participant_read on public.creator_conversations;
create policy conversation_participant_read on public.creator_conversations for select to authenticated using (
  (select auth.uid()) in (participant_a,participant_b) and
  not exists (select 1 from public.creator_user_blocks b where (b.blocker_id=(select auth.uid()) and b.blocked_id=case when participant_a=(select auth.uid()) then participant_b else participant_a end) or (b.blocked_id=(select auth.uid()) and b.blocker_id=case when participant_a=(select auth.uid()) then participant_b else participant_a end))
);

grant update (read_at) on public.creator_messages to authenticated;
revoke update on public.creator_messages from authenticated;
grant update (read_at) on public.creator_messages to authenticated;
drop policy message_participant_update_read on public.creator_messages;
create policy message_recipient_mark_read on public.creator_messages for update to authenticated
using (exists (select 1 from public.creator_conversations c where c.id=conversation_id and (select auth.uid()) in (c.participant_a,c.participant_b) and sender_id <> (select auth.uid())))
with check (exists (select 1 from public.creator_conversations c where c.id=conversation_id and (select auth.uid()) in (c.participant_a,c.participant_b) and sender_id <> (select auth.uid())));

create or replace function public.creator_marketplace_create_service_request(p_listing_id uuid, p_message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_buyer uuid := auth.uid(); v_creator uuid; v_id uuid; v_count bigint;
begin
  if v_buyer is null or char_length(btrim(coalesce(p_message,''))) not between 1 and 4000 then raise exception 'invalid_request'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_buyer::text,0));
  select count(*) into v_count from public.creator_service_requests r where r.buyer_id=v_buyer and r.created_at>now()-interval '1 day';
  if v_count>=20 then raise exception 'request_rate_limited'; end if;
  select creator_id into v_creator from public.creator_service_listings where id=p_listing_id and is_published;
  if v_creator is null or v_creator=v_buyer then raise exception 'listing_unavailable'; end if;
  if exists (select 1 from public.creator_user_blocks b where (b.blocker_id=v_buyer and b.blocked_id=v_creator) or (b.blocker_id=v_creator and b.blocked_id=v_buyer)) then raise exception 'listing_unavailable'; end if;
  insert into public.creator_service_requests(listing_id,buyer_id,creator_id,message) values(p_listing_id,v_buyer,v_creator,btrim(p_message)) returning id into v_id;
  insert into public.creator_service_request_events(service_request_id,actor_id,event_type) values(v_id,v_buyer,'enquiry');
  return v_id;
end; $$;
revoke all on function public.creator_marketplace_create_service_request(uuid,text) from public, anon;
grant execute on function public.creator_marketplace_create_service_request(uuid,text) to authenticated;

create or replace function public.creator_marketplace_transition_service_request(p_id uuid,p_action text,p_quote_minor bigint default null,p_quote_currency text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_row public.creator_service_requests%rowtype; v_next text; v_currency text;
begin
  if v_actor is null then raise exception 'authentication_required'; end if;
  select * into v_row from public.creator_service_requests where id=p_id for update;
  if not found or v_actor not in (v_row.buyer_id,v_row.creator_id) then raise exception 'request_unavailable'; end if;
  select currency into v_currency from public.creator_service_listings where id=v_row.listing_id;
  if v_actor=v_row.creator_id and p_action='quote' and v_row.status in ('enquiry','quoted') and p_quote_minor is not null and p_quote_minor>=0 and p_quote_currency=v_currency then v_next:='quoted';
  elsif v_actor=v_row.creator_id and p_action='accept' and v_row.status in ('enquiry','quoted') then v_next:='accepted';
  elsif v_actor=v_row.creator_id and p_action='reject' and v_row.status in ('enquiry','quoted') then v_next:='rejected';
  elsif v_actor=v_row.buyer_id and p_action='accept' and v_row.status='quoted' then v_next:='accepted';
  elsif v_actor=v_row.buyer_id and p_action='cancel' and v_row.status in ('enquiry','quoted','accepted') then v_next:='cancelled';
  elsif v_actor=v_row.creator_id and p_action='start' and v_row.status='accepted' then v_next:='in_progress';
  elsif v_actor=v_row.creator_id and p_action='complete' and v_row.status='in_progress' then v_next:='completed';
  else raise exception 'invalid_transition'; end if;
  update public.creator_service_requests set status=v_next,quote_minor=case when p_action='quote' then p_quote_minor else quote_minor end,quote_currency=case when p_action='quote' then p_quote_currency else quote_currency end,updated_at=now() where id=p_id;
  insert into public.creator_service_request_events(service_request_id,actor_id,event_type,details) values(p_id,v_actor,case when v_next='in_progress' then 'started' else v_next end,jsonb_build_object('quote_minor',case when p_action='quote' then p_quote_minor else null end,'quote_currency',case when p_action='quote' then p_quote_currency else null end));
  return true;
end; $$;
revoke all on function public.creator_marketplace_transition_service_request(uuid,text,bigint,text) from public, anon;
grant execute on function public.creator_marketplace_transition_service_request(uuid,text,bigint,text) to authenticated;

alter table public.creator_marketplace_reports add constraint creator_marketplace_reports_review_fk foreign key (review_id) references public.creator_reviews(id) on delete cascade;

-- Admin operations use the platform's server-controlled app_metadata role only.
grant update (is_published) on public.creator_service_listings to authenticated;
create policy service_listing_admin_moderate on public.creator_service_listings for update to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin') with check ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
create or replace function public.guard_creator_marketplace_profile_moderation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'platform_role')='super_admin' and auth.uid() is distinct from old.creator_id and (to_jsonb(new)-'is_public') is distinct from (to_jsonb(old)-'is_public') then raise exception 'moderation_field_not_allowed'; end if;
  return new;
end; $$;
create trigger guard_creator_marketplace_profile_moderation before update on public.creator_marketplace_profiles for each row execute function public.guard_creator_marketplace_profile_moderation();
create or replace function public.guard_creator_service_listing_moderation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'platform_role')='super_admin' and auth.uid() is distinct from old.creator_id and (to_jsonb(new)-'is_published') is distinct from (to_jsonb(old)-'is_published') then raise exception 'moderation_field_not_allowed'; end if;
  return new;
end; $$;
create trigger guard_creator_service_listing_moderation before update on public.creator_service_listings for each row execute function public.guard_creator_service_listing_moderation();
grant select, update (status,resolution_note,resolved_at) on public.creator_marketplace_reports to authenticated;
create policy report_admin_review on public.creator_marketplace_reports for select to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
create policy report_admin_update on public.creator_marketplace_reports for update to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin') with check ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
grant update (is_hidden) on public.creator_reviews to authenticated;
create policy review_admin_moderate on public.creator_reviews for update to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin') with check ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
create policy review_admin_read on public.creator_reviews for select to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');

create table public.creator_marketplace_moderation_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null check (entity_type in ('report','listing','review','profile')),
  entity_id uuid not null,
  event_type text not null check (event_type in ('report_status_changed','listing_visibility_changed','review_visibility_changed','profile_visibility_changed')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details)='object'),
  created_at timestamptz not null default now()
);
create index marketplace_moderation_events_created_idx on public.creator_marketplace_moderation_events(created_at desc);
alter table public.creator_marketplace_moderation_events enable row level security;
grant select on public.creator_marketplace_moderation_events to authenticated;
create policy marketplace_moderation_events_admin_read on public.creator_marketplace_moderation_events for select to authenticated using ((auth.jwt()->'app_metadata'->>'platform_role')='super_admin');
create or replace function public.record_creator_marketplace_moderation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_event text; v_changed boolean:=false; v_entity uuid;
begin
  if tg_table_name='creator_marketplace_reports' and new.status is distinct from old.status then v_type:='report';v_event:='report_status_changed';v_changed:=true;v_entity:=new.id;
  elsif tg_table_name='creator_service_listings' and new.is_published is distinct from old.is_published then v_type:='listing';v_event:='listing_visibility_changed';v_changed:=true;v_entity:=new.id;
  elsif tg_table_name='creator_reviews' and new.is_hidden is distinct from old.is_hidden then v_type:='review';v_event:='review_visibility_changed';v_changed:=true;v_entity:=new.id;
  elsif tg_table_name='creator_marketplace_profiles' and new.is_public is distinct from old.is_public then v_type:='profile';v_event:='profile_visibility_changed';v_changed:=true;v_entity:=new.creator_id; end if;
  if v_changed then insert into public.creator_marketplace_moderation_events(actor_id,entity_type,entity_id,event_type,details) values(auth.uid(),v_type,v_entity,v_event,jsonb_build_object('before',case when tg_table_name='creator_marketplace_reports' then to_jsonb(old)->>'status' when tg_table_name='creator_service_listings' then to_jsonb(old)->>'is_published' when tg_table_name='creator_reviews' then to_jsonb(old)->>'is_hidden' else to_jsonb(old)->>'is_public' end,'after',case when tg_table_name='creator_marketplace_reports' then to_jsonb(new)->>'status' when tg_table_name='creator_service_listings' then to_jsonb(new)->>'is_published' when tg_table_name='creator_reviews' then to_jsonb(new)->>'is_hidden' else to_jsonb(new)->>'is_public' end)); end if;
  return new;
end; $$;
create trigger creator_marketplace_report_audit after update on public.creator_marketplace_reports for each row execute function public.record_creator_marketplace_moderation();
create trigger creator_marketplace_listing_audit after update on public.creator_service_listings for each row execute function public.record_creator_marketplace_moderation();
create trigger creator_marketplace_review_audit after update on public.creator_reviews for each row execute function public.record_creator_marketplace_moderation();
create trigger creator_marketplace_profile_audit after update on public.creator_marketplace_profiles for each row execute function public.record_creator_marketplace_moderation();

-- Restrict writes to message data: only service RPCs can alter workflow status or quote fields.
revoke all on public.creator_service_requests from anon, authenticated;
grant select on public.creator_service_requests to authenticated;

-- Normalize effective grants after all table definitions so project default privileges cannot widen access.
revoke all on public.creator_marketplace_profiles,public.creator_collaborations,public.creator_collaboration_events,public.creator_service_listings,public.creator_service_requests,public.creator_service_request_events,public.creator_conversations,public.creator_messages,public.creator_marketplace_reports,public.creator_reviews,public.creator_user_blocks,public.creator_marketplace_moderation_events from public,anon,authenticated;
grant select on public.creator_marketplace_profiles to anon;
grant select,insert,update,delete on public.creator_marketplace_profiles to authenticated;
grant select on public.creator_collaborations,public.creator_collaboration_events,public.creator_service_requests,public.creator_service_request_events,public.creator_conversations to authenticated;
grant select,insert,update,delete on public.creator_service_listings to authenticated;
grant select on public.creator_service_listings to anon;
grant select,insert (conversation_id,sender_id,body,attachment_path) on public.creator_messages to authenticated;
grant update (read_at) on public.creator_messages to authenticated;
grant select,insert (reporter_id,reported_user_id,listing_id,review_id,reason),update (status,resolution_note,resolved_at) on public.creator_marketplace_reports to authenticated;
grant select,insert,update (creator_response,is_hidden),delete on public.creator_reviews to authenticated;
grant select on public.creator_reviews to anon;
grant select,insert,update (blocked_id),delete on public.creator_user_blocks to authenticated;
grant select on public.creator_marketplace_moderation_events to authenticated;

commit;
