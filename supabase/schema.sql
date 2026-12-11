-- Bomraro IA — esquema multi-barbearia. Rode no SQL Editor do Supabase.
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  nome text not null check (char_length(nome) between 2 and 60),
  slogan text check (char_length(slogan) <= 140),
  endereco text check (char_length(endereco) <= 200),
  whatsapp text check (whatsapp ~ '^[0-9]{10,15}$'),
  catalog jsonb not null default '[]' check (jsonb_typeof(catalog) = 'array' and jsonb_array_length(catalog) <= 30),
  plans jsonb not null default '[]' check (jsonb_typeof(plans) = 'array' and jsonb_array_length(plans) <= 10),
  ativo boolean not null default false,  -- só você (admin) ativa, pelo SQL Editor
  created_at timestamptz not null default now()
);

alter table public.shops enable row level security;

create policy "dono le" on public.shops for select using (owner_id = auth.uid());
create policy "dono cria" on public.shops for insert with check (owner_id = auth.uid());
create policy "dono edita" on public.shops for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "dono apaga" on public.shops for delete using (owner_id = auth.uid());

-- Usuários logados não ativam a própria barbearia nem trocam o dono.
-- (No SQL Editor auth.uid() é nulo, então você consegue ativar.)
create or replace function public.shops_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.ativo := false;
    else
      new.ativo := old.ativo;
      new.owner_id := old.owner_id;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists shops_guard on public.shops;
create trigger shops_guard before insert or update on public.shops
for each row execute function public.shops_guard();

-- Visão pública: só barbearias ativas e sem owner_id.
create or replace view public.public_shops as
  select slug, nome, slogan, endereco, whatsapp, catalog, plans
  from public.shops where ativo;
grant select on public.public_shops to anon, authenticated;

-- Para ativar uma barbearia depois de combinar/receber:
--   update public.shops set ativo = true where slug = 'bomraro';

-- =====================================================================
-- Créditos da análise de visagismo paga (cliente final)
-- =====================================================================
create table if not exists public.analysis_credits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  credits integer not null default 0 check (credits >= 0),
  updated_at timestamptz not null default now()
);
alter table public.analysis_credits enable row level security;
-- O usuário só LÊ o próprio saldo. Ninguém escreve pelo front.
create policy "le o proprio saldo" on public.analysis_credits for select using (user_id = auth.uid());

create or replace function public.my_analysis_credits() returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((select credits from analysis_credits where user_id = auth.uid()), 0);
$$;

-- Debita 1 crédito de forma atômica. Retorna true se debitou.
create or replace function public.consume_analysis_credit() returns boolean
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update analysis_credits set credits = credits - 1, updated_at = now()
   where user_id = auth.uid() and credits > 0;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.my_analysis_credits() from public, anon;
revoke all on function public.consume_analysis_credit() from public, anon;
grant execute on function public.my_analysis_credits() to authenticated;
grant execute on function public.consume_analysis_credit() to authenticated;

-- Para dar créditos manualmente depois de confirmar um pagamento (até integrar o webhook):
--   insert into public.analysis_credits (user_id, credits)
--   select id, 1 from auth.users where email = 'cliente@exemplo.com'
--   on conflict (user_id) do update set credits = analysis_credits.credits + excluded.credits, updated_at = now();
