import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  dispatchNotifications,
  getCorsHeaders,
  isOriginAllowed,
  verifyTurnstile,
  type PrivateSettings,
} from '../_shared/notify.ts';

function normalizePhone(raw: string): string {
  return raw.trim();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const corsHeaders = getCorsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!isOriginAllowed(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await req.json();

    // 1. Проверка honeypot (ловушка для ботов)
    if (body?.website_url && String(body.website_url).trim() !== '') {
      return new Response(JSON.stringify({ ok: true, id: 'ignored' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 2. Проверка Cloudflare Turnstile
    const remoteIp = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for');
    const turnstileValid = await verifyTurnstile(String(body?.turnstile_token || ''), remoteIp);
    if (!turnstileValid) {
      return new Response(JSON.stringify({ error: 'Не пройдена проверка антиспам. Обновите страницу и попробуйте снова.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 3. Серверная валидация полей
    const name = String(body?.name || '').trim();
    const phone = normalizePhone(String(body?.phone || ''));
    const digits = phone.replace(/\D/g, '');
    const email = String(body?.email || '').trim().toLowerCase();
    const consent = Boolean(body?.consent);

    if (name.length < 2 || name.length > 80) {
      return new Response(JSON.stringify({ error: 'Укажите имя (от 2 до 80 символов).' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (digits.length < 10 || digits.length > 15) {
      return new Response(JSON.stringify({ error: 'Укажите корректный номер телефона.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!isValidEmail(email) || email.length > 120) {
      return new Response(JSON.stringify({ error: 'Укажите корректный e-mail.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!consent) {
      return new Response(JSON.stringify({ error: 'Необходимо согласие на обработку персональных данных.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const leadRow = {
      name,
      phone,
      email,
      request_tag: String(body?.request_tag || '').trim().slice(0, 120),
      source: String(body?.source || 'Лендинг').trim().slice(0, 160),
      utm_source: String(body?.utm_source || '').trim().slice(0, 100),
      utm_medium: String(body?.utm_medium || '').trim().slice(0, 100),
      utm_campaign: String(body?.utm_campaign || '').trim().slice(0, 100),
      page_url: String(body?.page_url || '').trim().slice(0, 500),
      status: 'new',
      tg_status: 'pending',
      email_status: 'pending',
    };

    // 4. Сначала сохраняем заявку в БД, чтобы она никогда не потерялась
    const { data: insertedLead, error: insertError } = await supabase
      .from('leads')
      .insert(leadRow)
      .select('*')
      .single();

    if (insertError || !insertedLead) {
      throw new Error(insertError?.message || 'Failed to insert lead');
    }

    // 5. Читаем закрытые настройки Акданы
    const { data: settingsRow } = await supabase
      .from('private_settings')
      .select('notify_email, telegram_chat_ids, enable_telegram, enable_email')
      .eq('id', 1)
      .maybeSingle();

    const settings: PrivateSettings = {
      notify_email: settingsRow?.notify_email || '',
      telegram_chat_ids: settingsRow?.telegram_chat_ids || '',
      enable_telegram: settingsRow?.enable_telegram ?? true,
      enable_email: settingsRow?.enable_email ?? true,
    };

    // 6. Параллельная отправка в Telegram и E-mail
    const dispatchResult = await dispatchNotifications(insertedLead, settings, false);

    // 7. Фиксируем статусы доставки в записи лида
    await supabase
      .from('leads')
      .update({
        tg_status: dispatchResult.tg_status,
        email_status: dispatchResult.email_status,
        delivery_error: dispatchResult.delivery_error,
      })
      .eq('id', insertedLead.id);

    return new Response(
      JSON.stringify({
        ok: true,
        id: insertedLead.id,
        tg_status: dispatchResult.tg_status,
        email_status: dispatchResult.email_status,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: 'Ошибка сервера при обработке заявки.',
        detail: err instanceof Error ? err.message : String(err),
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
