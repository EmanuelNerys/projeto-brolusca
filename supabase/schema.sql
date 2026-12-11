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
