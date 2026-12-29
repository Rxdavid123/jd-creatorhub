create table if not exists public.ai_studio_generations (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  tool_id text not null check (char_length(tool_id) between 1 and 80),
  status text not null check (status in ('succeeded', 'failed')),
  error_code text check (error_code is null or char_length(error_code) <= 80),
  model text not null check (char_length(model) between 1 and 120),
  input_chars integer not null check (input_chars >= 0),
  output_text text check (output_text is null or char_length(output_text) <= 20000),
  created_at timestamptz not null default now()
);

create index if not exists ai_studio_generations_creator_created_idx
  on public.ai_studio_generations (creator_id, created_at desc);

alter table public.ai_studio_generations enable row level security;

grant select, insert on public.ai_studio_generations to authenticated;

drop policy if exists ai_studio_generations_owner_select on public.ai_studio_generations;
drop policy if exists ai_studio_generations_owner_insert on public.ai_studio_generations;

create policy ai_studio_generations_owner_select on public.ai_studio_generations
for select to authenticated
using ((select auth.uid()) = creator_id);

create policy ai_studio_generations_owner_insert on public.ai_studio_generations
for insert to authenticated
with check ((select auth.uid()) = creator_id);

-- No update or delete grants: generation history is an append-only usage record.
