begin;

create table if not exists public.platform_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null check (char_length(event_key) between 1 and 200),
  category text not null check (category in ('orders','products','affiliates','collaborations','messages','subscriptions','support','security','announcements')),
  title text not null check (char_length(btrim(title)) between 1 and 180),
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  href text check (href is null or (href like '/%' and href not like '//%' and char_length(href) <= 500)),
  source_type text,
  source_id text,
  read_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (recipient_id, event_key)
);
create index if not exists platform_notifications_recipient_created_idx on public.platform_notifications (recipient_id, created_at desc, id desc) where archived_at is null;
create index if not exists platform_notifications_unread_idx on public.platform_notifications (recipient_id, created_at desc) where read_at is null and archived_at is null;
alter table public.platform_notifications enable row level security;
revoke all on public.platform_notifications from public, anon, authenticated;
grant select, delete on public.platform_notifications to authenticated;
grant update (read_at, archived_at) on public.platform_notifications to authenticated;
grant all on public.platform_notifications to service_role;
create policy platform_notifications_read_own on public.platform_notifications for select to authenticated using (recipient_id = (select auth.uid()));
create policy platform_notifications_update_own on public.platform_notifications for update to authenticated using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
create policy platform_notifications_delete_own on public.platform_notifications for delete to authenticated using (recipient_id = (select auth.uid()));

create or replace function public.capture_creator_growth_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.insert_platform_notification(new.creator_id,'growth_notification:'||new.id::text,'products',new.title,new.message,'/dashboard/growth','creator_growth_notification',new.id::text,new.read_at,new.created_at);
  return new;
end;
$$;
create trigger platform_capture_growth_notification after insert on public.creator_growth_notifications for each row execute function public.capture_creator_growth_notification();
create or replace function public.capture_order_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_recipient uuid;
  v_key text;
  v_title text;
begin
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then return new; end if;
  end if;
  select s.user_id into v_recipient from public.stores s where s.id = new.store_id;
  if v_recipient is null then return new; end if;
  if tg_op = 'INSERT' then v_key := 'order:'||new.id::text||':created'; v_title := 'New order received';
  else v_key := 'order:'||new.id::text||':status:'||new.status||':'||new.updated_at::text; v_title := 'Order status updated'; end if;
  perform public.insert_platform_notification(v_recipient,v_key,'orders',v_title,'Order status: '||new.status,'/dashboard/orders','order',new.id::text,null,pg_catalog.now());
  return new;
end;
$$;
create trigger platform_capture_order_notification after insert or update on public.orders for each row execute function public.capture_order_notification();

create or replace function public.capture_creator_message_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_recipient uuid;
begin
  select case when c.participant_a = new.sender_id then c.participant_b else c.participant_a end into v_recipient
  from public.creator_conversations c where c.id = new.conversation_id and new.sender_id in (c.participant_a,c.participant_b);
  if v_recipient is not null then
    perform public.insert_platform_notification(v_recipient,'creator_message:'||new.id::text,'messages','New CreatorHub message','A participant sent you a message. Open your conversation to view it.','/dashboard/marketplace?conversation='||new.conversation_id::text,'creator_message',new.id::text,null,pg_catalog.now());
  end if;
  return new;
end;
$$;
create trigger platform_capture_creator_message after insert on public.creator_messages for each row execute function public.capture_creator_message_notification();

create or replace function public.capture_service_request_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_recipient uuid;
  v_key text;
begin
  if tg_op = 'INSERT' then v_recipient := new.creator_id; v_key := 'service_request:'||new.id::text||':created';
  elsif new.status is distinct from old.status then v_recipient := new.buyer_id; v_key := 'service_request:'||new.id::text||':status:'||new.status||':'||new.updated_at::text;
  else return new; end if;
  perform public.insert_platform_notification(v_recipient,v_key,'collaborations',case when tg_op='INSERT' then 'New service enquiry' else 'Collaboration request updated' end,'There is an update to a creator service request.','/dashboard/marketplace','creator_service_request',new.id::text,null,pg_catalog.now());
  return new;
end;
$$;
create trigger platform_capture_service_request after insert or update on public.creator_service_requests for each row execute function public.capture_service_request_notification();

create or replace function public.capture_affiliate_commission_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_recipient uuid;
  v_key text;
begin
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then return new; end if;
  end if;
  select a.affiliate_user_id into v_recipient from public.creator_affiliates a where a.id = new.affiliate_id;
  if v_recipient is null then return new; end if;
  if tg_op = 'INSERT' then v_key := 'affiliate_commission:'||new.id::text||':created';
  else v_key := 'affiliate_commission:'||new.id::text||':status:'||new.status||':'||new.updated_at::text; end if;
  perform public.insert_platform_notification(v_recipient,v_key,'affiliates','Affiliate commission updated','Commission status: '||new.status,'/dashboard/affiliates','affiliate_commission',new.id::text,null,pg_catalog.now());
  return new;
end;
$$;
create trigger platform_capture_affiliate_commission after insert or update on public.creator_affiliate_commissions for each row execute function public.capture_affiliate_commission_notification();

create or replace function public.capture_platform_subscription_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then return new; end if;
  end if;
  perform public.insert_platform_notification(new.creator_id,'platform_subscription:'||new.id::text||':status:'||new.status||':'||new.updated_at::text,'subscriptions','Subscription status updated','Your subscription status is now '||new.status||'.','/dashboard/billing','platform_subscription',new.id::text,null,pg_catalog.now());
  return new;
end;
$$;
create trigger platform_capture_subscription_notification after insert or update on public.platform_subscriptions for each row execute function public.capture_platform_subscription_notification();

create table if not exists public.platform_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  categories jsonb not null default '{}'::jsonb check (jsonb_typeof(categories) = 'object'),
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text not null default 'UTC' check (char_length(timezone) between 1 and 80),
  updated_at timestamptz not null default now()
);
alter table public.platform_notification_preferences enable row level security;
revoke all on public.platform_notification_preferences from public, anon, authenticated;
grant select, insert, update on public.platform_notification_preferences to authenticated;
grant all on public.platform_notification_preferences to service_role;
create policy platform_notification_preferences_own on public.platform_notification_preferences for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.insert_platform_notification(
  p_recipient_id uuid, p_event_key text, p_category text, p_title text, p_body text,
  p_href text, p_source_type text, p_source_id text, p_read_at timestamptz, p_created_at timestamptz
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_category <> 'security' and exists (
    select 1 from public.platform_notification_preferences p
    where p.user_id = p_recipient_id and p.categories->p_category->>'in_app' = 'false'
  ) then return; end if;
  insert into public.platform_notifications (recipient_id,event_key,category,title,body,href,source_type,source_id,read_at,created_at)
  values (p_recipient_id,p_event_key,p_category,p_title,p_body,p_href,p_source_type,p_source_id,p_read_at,coalesce(p_created_at,pg_catalog.now()))
  on conflict (recipient_id,event_key) do nothing;
end;
$$;
revoke all on function public.insert_platform_notification(uuid,text,text,text,text,text,text,text,timestamptz,timestamptz) from public, anon, authenticated;

insert into public.platform_notifications (recipient_id,event_key,category,title,body,href,source_type,source_id,read_at,created_at)
select n.creator_id,'growth_notification:'||n.id::text,'products',n.title,n.message,'/dashboard/growth','creator_growth_notification',n.id::text,n.read_at,n.created_at
from public.creator_growth_notifications n
where not exists (
  select 1 from public.platform_notification_preferences p
  where p.user_id=n.creator_id and p.categories->'products'->>'in_app'='false'
)
on conflict (recipient_id,event_key) do nothing;

create table if not exists public.platform_email_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references auth.users(id) on delete set null,
  recipient_email text not null check (char_length(recipient_email) between 3 and 320),
  category text not null check (category in ('orders','products','affiliates','collaborations','messages','subscriptions','support','security','announcements')),
  template_key text not null check (char_length(template_key) between 1 and 100),
  variables jsonb not null default '{}'::jsonb check (jsonb_typeof(variables) = 'object'),
  idempotency_key text not null unique check (char_length(idempotency_key) between 1 and 200),
  status text not null default 'pending' check (status in ('pending','processing','delivered','failed','cancelled','dead_letter')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 8),
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  failure_reason text check (failure_reason is null or char_length(failure_reason) <= 1000),
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'delivered') = (delivered_at is not null))
);
create index if not exists platform_email_outbox_queue_idx on public.platform_email_outbox (status, next_attempt_at, created_at);
alter table public.platform_email_outbox enable row level security;
revoke all on public.platform_email_outbox from public, anon, authenticated;
grant all on public.platform_email_outbox to service_role;
grant select on public.platform_email_outbox to authenticated;
create policy platform_email_outbox_admin_read on public.platform_email_outbox for select to authenticated using (public.is_platform_super_admin());

create table if not exists public.platform_email_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  outbox_id uuid not null references public.platform_email_outbox(id) on delete cascade,
  attempt integer not null check (attempt between 1 and 8),
  outcome text not null check (outcome in ('provider_accepted','transient_failure','permanent_failure','cancelled')),
  provider_name text,
  provider_message_id text,
  failure_reason text check (failure_reason is null or char_length(failure_reason) <= 1000),
  created_at timestamptz not null default now(),
  unique (outbox_id, attempt)
);
alter table public.platform_email_delivery_logs enable row level security;
revoke all on public.platform_email_delivery_logs from public, anon, authenticated;
grant all on public.platform_email_delivery_logs to service_role;
grant select on public.platform_email_delivery_logs to authenticated;
create policy platform_email_logs_admin_read on public.platform_email_delivery_logs for select to authenticated using (public.is_platform_super_admin());

create table if not exists public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 180),
  body text not null check (char_length(btrim(body)) between 3 and 5000),
  announcement_type text not null check (announcement_type in ('product_update','maintenance','important')),
  target_group text not null check (target_group in ('all_users','creators','affiliates','selected')),
  target_user_ids uuid[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','scheduled','published','cancelled')),
  scheduled_for timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status <> 'scheduled') or scheduled_for is not null),
  check ((target_group = 'selected') or cardinality(target_user_ids) = 0)
);
create index if not exists platform_announcements_status_schedule_idx on public.platform_announcements (status, scheduled_for);
alter table public.platform_announcements enable row level security;
revoke all on public.platform_announcements from public, anon, authenticated;
grant all on public.platform_announcements to service_role;
grant select on public.platform_announcements to authenticated;
create policy platform_announcements_admin_read on public.platform_announcements for select to authenticated using (public.is_platform_super_admin());

create table if not exists public.platform_announcement_recipients (
  announcement_id uuid not null references public.platform_announcements(id) on delete restrict,
  recipient_id uuid not null references auth.users(id) on delete restrict,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (announcement_id, recipient_id)
);
create index if not exists platform_announcement_recipients_user_idx on public.platform_announcement_recipients (recipient_id, created_at desc);
alter table public.platform_announcement_recipients enable row level security;
revoke all on public.platform_announcement_recipients from public, anon, authenticated;
grant select on public.platform_announcement_recipients to authenticated;
grant update (acknowledged_at) on public.platform_announcement_recipients to authenticated;
grant all on public.platform_announcement_recipients to service_role;
create policy platform_announcement_recipients_read_own on public.platform_announcement_recipients for select to authenticated using (recipient_id = (select auth.uid()));
create policy platform_announcement_recipients_ack_own on public.platform_announcement_recipients for update to authenticated using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()) and acknowledged_at is not null);
create policy platform_announcement_recipients_admin_read on public.platform_announcement_recipients for select to authenticated using (public.is_platform_super_admin());

create table if not exists public.platform_communications_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (char_length(action) between 1 and 80),
  entity_id uuid,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists platform_communications_audit_created_idx on public.platform_communications_audit (created_at desc);
alter table public.platform_communications_audit enable row level security;
revoke all on public.platform_communications_audit from public, anon, authenticated;
grant select on public.platform_communications_audit to authenticated;
grant all on public.platform_communications_audit to service_role;
create policy platform_communications_audit_admin_read on public.platform_communications_audit for select to authenticated using (public.is_platform_super_admin());

create or replace function public.audit_platform_announcement_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_action text;
  v_recipient_count bigint := 0;
begin
  if tg_op = 'INSERT' then v_action := 'announcement.created';
  elsif new.status is distinct from old.status then v_action := 'announcement.'||new.status;
  else v_action := 'announcement.edited'; end if;
  if tg_op = 'UPDATE' and new.status = 'published' then
    select count(*) into v_recipient_count from public.platform_announcement_recipients r where r.announcement_id = new.id;
  end if;
  insert into public.platform_communications_audit(actor_id,action,entity_id,details)
  values (new.updated_by,v_action,new.id,pg_catalog.jsonb_build_object('status',new.status,'target_group',new.target_group,'recipient_count',v_recipient_count));
  return new;
end;
$$;
revoke all on function public.audit_platform_announcement_change() from public, anon, authenticated;
create trigger platform_announcements_audit after insert or update on public.platform_announcements for each row execute function public.audit_platform_announcement_change();

create or replace function public.prevent_platform_communications_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'communications_audit_is_immutable';
end;
$$;
revoke all on function public.prevent_platform_communications_audit_mutation() from public, anon, authenticated;
create trigger platform_communications_audit_immutable before update or delete on public.platform_communications_audit for each row execute function public.prevent_platform_communications_audit_mutation();

create or replace function public.set_platform_communications_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;
revoke all on function public.set_platform_communications_updated_at() from public, anon, authenticated;
create trigger platform_email_outbox_updated_at before update on public.platform_email_outbox for each row execute function public.set_platform_communications_updated_at();
create trigger platform_announcements_updated_at before update on public.platform_announcements for each row execute function public.set_platform_communications_updated_at();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.platform_notifications;
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

commit;
