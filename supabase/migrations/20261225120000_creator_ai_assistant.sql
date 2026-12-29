begin;

create table if not exists public.creator_ai_conversations (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation' check (char_length(title) between 1 and 120),
  module text not null default 'business_advisor' check (module in (
    'business_advisor', 'sales_insights', 'product_recommendations',
    'marketing_planner', 'customer_insights', 'revenue_forecasting'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, creator_id)
);

create table if not exists public.creator_ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  creator_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  created_at timestamptz not null default now(),
  constraint creator_ai_messages_conversation_owner_fk
    foreign key (conversation_id, creator_id)
    references public.creator_ai_conversations(id, creator_id)
    on delete cascade
);

create index if not exists creator_ai_conversations_creator_updated_idx
  on public.creator_ai_conversations(creator_id, updated_at desc);
create index if not exists creator_ai_messages_conversation_created_idx
  on public.creator_ai_messages(conversation_id, created_at);

alter table public.creator_ai_conversations enable row level security;
alter table public.creator_ai_messages enable row level security;

revoke all on public.creator_ai_conversations from anon, authenticated;
revoke all on public.creator_ai_messages from anon, authenticated;
grant select, insert on public.creator_ai_conversations to authenticated;
grant update (title, module, updated_at) on public.creator_ai_conversations to authenticated;
grant select, insert on public.creator_ai_messages to authenticated;

create policy creator_ai_conversations_select_own
  on public.creator_ai_conversations for select to authenticated
  using (creator_id = (select auth.uid()));
create policy creator_ai_conversations_insert_own
  on public.creator_ai_conversations for insert to authenticated
  with check (creator_id = (select auth.uid()));
create policy creator_ai_conversations_update_own
  on public.creator_ai_conversations for update to authenticated
  using (creator_id = (select auth.uid()))
  with check (creator_id = (select auth.uid()));
create policy creator_ai_messages_select_own
  on public.creator_ai_messages for select to authenticated
  using (
    creator_id = (select auth.uid())
    and exists (
      select 1 from public.creator_ai_conversations c
      where c.id = creator_ai_messages.conversation_id
        and c.creator_id = (select auth.uid())
    )
  );
create policy creator_ai_messages_insert_own
  on public.creator_ai_messages for insert to authenticated
  with check (
    creator_id = (select auth.uid())
    and exists (
      select 1 from public.creator_ai_conversations c
      where c.id = creator_ai_messages.conversation_id
        and c.creator_id = (select auth.uid())
    )
  );

commit;
