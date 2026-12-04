# Акдана — Лендинг и кабинет администратора (Профориентация)

Одностраничный продающий сайт для специалиста по профориентации Акданы с закрытой административной панелью (`/admin/`), спроектированный по принципам JAMstack: статический фронтенд на GitHub Pages и защищённый серверный бэкенд на Supabase.

---

## Архитектура и режимы работы

Проект состоит из двух независимых HTML-точек входа (Vite Multi-Page App):
- `/` (`index.html`) — лендинг с базовыми текстами, интерактивным примером итоговой карьерной карты, формой в модальном окне и стационарной формой внизу страницы.
- `/admin/` (`admin/index.html`) — админ-панель с мини-CRM заявок, управлением публичными контактами, закрытыми настройками уведомлений (Telegram / E-mail) и CMS-редактором контента и фото.

### Демо-режим и боевой режим Supabase
- **Демо-режим (включён автоматически, пока не заданы `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY`)**: сайт и `/admin/` полностью интерактивны на GitHub Pages сразу после деплоя. Новые заявки сохраняются в `localStorage` браузера, редактирование текстов, контактов и фото в админке сразу отражается на лендинге.
- **Боевой режим (Supabase + Edge Functions)**: при добавлении публичных переменных `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY` проект автоматически переключается на PostgreSQL, Supabase Auth, Supabase Storage и серверные функции `submit-lead` / `test-notify`.

---

## Локальный запуск

Требуется Node.js 20+ (проверено на Node 22).

```bash
npm install
npm run dev
```

Сборка продакшен-версии:
- Для подпапки GitHub Pages: `SITE_BASE=/proforientation/ npm run build`
- Для корня собственного домена: `SITE_BASE=/ npm run build`

---

## Подключение боевого бэкенда (Supabase + Telegram + E-mail + Turnstile)

### 1. База данных, RLS и хранилище фото (Supabase)
1. Создайте бесплатный проект на [supabase.com](https://supabase.com).
2. Откройте **SQL Editor** в панели Supabase и выполните целиком скрипт из файла `supabase/migrations/001_init_schema.sql`.
   Он создаст:
   - таблицы `admins`, `public_content`, `private_settings`, `leads`;
   - функцию `public.is_admin()` и политики Row Level Security (анонимный пользователь может только читать `public_content`, а `leads` и `private_settings` полностью закрыты);
   - публичный бакет Storage `media` (ограничение 5 МБ, форматы JPG/PNG/WebP).
3. Создайте учётную запись Акданы в **Authentication → Users → Add user** (e-mail и пароль).
4. Добавьте этот же e-mail в таблицу `public.admins`:
   ```sql
   insert into public.admins (user_id, email)
   select id, email from auth.users where email = 'akdana@example.com';
   ```

### 2. Создание Telegram-бота
1. Найдите в Telegram `@BotFather`, отправьте `/newbot` и получите `TELEGRAM_BOT_TOKEN`.
2. Перейдите в созданного бота и нажмите **Start** (`/start`) — бот не сможет отправлять уведомления, пока получатель не запустил его.
3. Узнайте свой числовой Chat ID (например, через `@userinfobot`) и позже впишите его в админке в разделе **«Контакты и уведомления»**.

### 3. Почтовый шлюз и антиспам Turnstile
1. Зарегистрируйтесь в **Resend** (`resend.com`) или **Brevo** (`brevo.com`) и получите API-ключ `EMAIL_API_KEY`.
2. В панели Cloudflare (бесплатно) создайте виджет **Turnstile** для доменов `alibeks.github.io` (и вашего будущего домена) и получите `TURNSTILE_SITE_KEY` и `TURNSTILE_SECRET_KEY`.

### 4. Деплой Edge Functions и секреты
Установите Supabase CLI и задеплойте функции, сохранив секреты только на сервере (никогда не добавляйте их в GitHub!):

```bash
npx supabase login
npx supabase link --project-ref <ВАШ_PROJECT_REF>

npx supabase secrets set \
  TELEGRAM_BOT_TOKEN="<ТОКЕН_БОТА>" \
  EMAIL_API_KEY="<КЛЮЧ_RESEND_ИЛИ_BREVO>" \
  EMAIL_PROVIDER="resend" \
  EMAIL_FROM="Акдана · Профориентация <onboarding@resend.dev>" \
  TURNSTILE_SECRET_KEY="<СЕКРЕТ_TURNSTILE>" \
  ALLOWED_ORIGINS="https://alibeks.github.io"

npx supabase functions deploy submit-lead --no-verify-jwt
npx supabase functions deploy test-notify --no-verify-jwt
```

> Примечание: `submit-lead` сам проверяет Origin, honeypot и токен Cloudflare Turnstile, а `test-notify` вручную проверяет JWT-токен и `public.is_admin()`.

### 5. Переменные в GitHub для автодеплоя
В репозитории GitHub откройте **Settings → Secrets and variables → Actions → Variables** и добавьте публичные переменные:
- `VITE_SUPABASE_URL` — `https://<project-ref>.supabase.co`
- `VITE_SUPABASE_ANON_KEY` — публичный `anon` ключ из Supabase (`Settings → API`)
- `VITE_FUNCTIONS_URL` — `https://<project-ref>.supabase.co/functions/v1`
- `VITE_TURNSTILE_SITE_KEY` — публичный ключ виджета Turnstile
- `SITE_BASE` — `/proforientation/` (на этапе GitHub Pages)
- `VITE_SITE_URL` — `https://alibeks.github.io/proforientation`

После сохранения переменных запустите workflow **Deploy to GitHub Pages** заново (Actions → Re-run / Run workflow).

---

## Переезд на собственный домен (бесшовный переход)

Код не привязан к подпапке `/proforientation/`. Все пути параметризованы через `SITE_BASE` и `resolveAssetUrl()`.

### Сценарий А — Привязка домена напрямую к GitHub Pages (бесплатный хостинг сохраняется)
1. Купите домен (например, `akdana-career.kz`) у регистратора.
2. В DNS-панели регистратора настройте записи:
   - 4 A-записи для корневого домена `@` на IP GitHub Pages: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - CNAME-запись `www` → `alibeks.github.io`
3. Создайте файл `public/CNAME` со строкой `akdana-career.kz` (или укажите домен в **Settings → Pages → Custom domain** и включите **Enforce HTTPS**).
4. В **Settings → Secrets and variables → Actions → Variables** обновите:
   - `SITE_BASE` = `/`
   - `VITE_SITE_URL` = `https://akdana-career.kz`
5. Обновите белый список доменов:
   - В Supabase секретах добавьте новый домен в `ALLOWED_ORIGINS`:
     `npx supabase secrets set ALLOWED_ORIGINS="https://akdana-career.kz,https://www.akdana-career.kz,https://alibeks.github.io"`
   - Добавьте `akdana-career.kz` в список доменов виджета **Cloudflare Turnstile** и в **Supabase → Authentication → URL Configuration (Site URL / Redirect URLs)**.
6. Сделайте пуш в `main` — сайт и `/admin/` переедут на `https://akdana-career.kz/`.

### Сценарий Б — Перенос на Cloudflare Pages, Vercel или свой VPS (Nginx)
1. Соберите статику под корень домена:
   ```bash
   SITE_BASE=/ VITE_SITE_URL=https://akdana-career.kz npm run build
   ```
   (либо укажите команду сборки `SITE_BASE=/ npm run build` и папку `dist` в настройках Cloudflare Pages / Vercel).
2. Загрузите папку `dist/` на хостинг.
3. Добавьте новый домен в `ALLOWED_ORIGINS` (Supabase Secrets), в Cloudflare Turnstile и в Supabase Auth Redirect URLs. База данных, админка, Telegram-бот и почта продолжат работать без изменений.
