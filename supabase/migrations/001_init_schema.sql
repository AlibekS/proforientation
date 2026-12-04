-- =====================================================================
-- 001_init_schema.sql
-- Инициализация схемы базы данных для лендинга Акданы (Supabase / PostgreSQL)
-- Включает: таблицы admins, public_content, private_settings, leads,
-- бакет Storage "media" и строгие политики RLS.
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Таблица администраторов
create table if not exists public.admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete cascade,
  email text unique not null,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

-- Функция проверки, является ли текущий пользователь администратором
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.admins a
    where (auth.uid() is not null and a.user_id = auth.uid())
       or (
         coalesce(auth.jwt() ->> 'email', '') <> ''
         and lower(a.email) = lower(auth.jwt() ->> 'email')
       )
  );
$$;

-- Только авторизованный администратор видит список админов
drop policy if exists "admins_select_self" on public.admins;
create policy "admins_select_self"
  on public.admins
  for select
  to authenticated
  using (public.is_admin());

-- 2. Таблица публичного контента (тексты, тарифы, кейсы, FAQ, публичные контакты)
create table if not exists public.public_content (
  key text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.public_content enable row level security;

drop policy if exists "public_content_select_all" on public.public_content;
create policy "public_content_select_all"
  on public.public_content
  for select
  to anon, authenticated
  using (true);

drop policy if exists "public_content_admin_insert" on public.public_content;
create policy "public_content_admin_insert"
  on public.public_content
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "public_content_admin_update" on public.public_content;
create policy "public_content_admin_update"
  on public.public_content
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "public_content_admin_delete" on public.public_content;
create policy "public_content_admin_delete"
  on public.public_content
  for delete
  to authenticated
  using (public.is_admin());

-- 3. Закрытая таблица настроек уведомлений (недоступна анонимно)
create table if not exists public.private_settings (
  id int primary key default 1 check (id = 1),
  notify_email text not null default '',
  telegram_chat_ids text not null default '',
  enable_telegram boolean not null default true,
  enable_email boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.private_settings enable row level security;

drop policy if exists "private_settings_admin_select" on public.private_settings;
create policy "private_settings_admin_select"
  on public.private_settings
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "private_settings_admin_insert" on public.private_settings;
create policy "private_settings_admin_insert"
  on public.private_settings
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "private_settings_admin_update" on public.private_settings;
create policy "private_settings_admin_update"
  on public.private_settings
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 4. Таблица заявок (leads) — анонимное чтение и прямая вставка полностью закрыты!
-- Запись новых заявок идёт строго через серверную Edge Function submit-lead (service_role_key).
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  email text not null,
  request_tag text not null default '',
  source text not null default '',
  utm_source text not null default '',
  utm_medium text not null default '',
  utm_campaign text not null default '',
  page_url text not null default '',
  status text not null default 'new'
    check (status in ('new', 'in_progress', 'scheduled', 'completed', 'archived')),
  notes text not null default '',
  tg_status text not null default 'pending',
  email_status text not null default 'pending',
  delivery_error text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists leads_created_at_idx on public.leads (created_at desc);
create index if not exists leads_status_idx on public.leads (status);

alter table public.leads enable row level security;

drop policy if exists "leads_admin_all" on public.leads;
create policy "leads_admin_all"
  on public.leads
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 5. Бакет Storage "media" (публичное чтение, загрузка/удаление только админом, до 5 МБ)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "media_public_read" on storage.objects;
create policy "media_public_read"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'media');

drop policy if exists "media_admin_insert" on storage.objects;
create policy "media_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'media' and public.is_admin());

drop policy if exists "media_admin_update" on storage.objects;
create policy "media_admin_update"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'media' and public.is_admin())
  with check (bucket_id = 'media' and public.is_admin());

drop policy if exists "media_admin_delete" on storage.objects;
create policy "media_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'media' and public.is_admin());

-- 6. Начальная запись настроек уведомлений
insert into public.private_settings (id, notify_email, telegram_chat_ids, enable_telegram, enable_email)
values (1, '', '', true, true)
on conflict (id) do nothing;
