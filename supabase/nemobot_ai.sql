-- Rode no SQL Editor do projeto Supabase DO NEMOBOT (elkpsjbrbucaohbmbfup).
-- Conta quantas respostas de IA cada conta usou no dia. Não guarda mensagens.
create table if not exists public.nemobot_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  used integer not null default 0,
  primary key (user_id, day)
);
alter table public.nemobot_ai_usage enable row level security;
revoke all on public.nemobot_ai_usage from anon, authenticated;

create or replace function public.nemobot_ai_consume(p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'America/Sao_Paulo')::date;
  v_used integer;
begin
  if v_user is null or p_limit < 1 then return false; end if;
  insert into public.nemobot_ai_usage as u (user_id, day, used)
  values (v_user, v_day, 1)
  on conflict (user_id, day) do update set used = u.used + 1 where u.used < p_limit
  returning used into v_used;
  return v_used is not null;
end;
$$;
revoke all on function public.nemobot_ai_consume(integer) from public, anon;
grant execute on function public.nemobot_ai_consume(integer) to authenticated;
