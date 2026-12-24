-- One row per player: all three games and the shared wallet. Row-level security: each signed-in player can only see and change their own row.
create table if not exists public.saves (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (pg_column_size(data) < 65536),
  updated_at timestamptz not null default now()
);

alter table public.saves enable row level security;

create policy "read own save" on public.saves for select to authenticated using (auth.uid() = user_id);
create policy "create own save" on public.saves for insert to authenticated with check (auth.uid() = user_id);
create policy "update own save" on public.saves for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- signed-in players only: nothing for visitors without an account, and no deleting
revoke all on public.saves from anon, authenticated;
grant select, insert, update on public.saves to authenticated;
