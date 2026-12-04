import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  dispatchNotifications,
  getCorsHeaders,
  type PrivateSettings,
} from '../_shared/notify.ts';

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

  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Требуется авторизация администратора.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    // Проверяем токен пользователя и права администратора через RLS-клиент
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Сессия недействительна.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: adminCheck } = await userClient.rpc('is_admin');
    if (!adminCheck) {
      return new Response(JSON.stringify({ error: 'Доступ запрещён.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();
    const action = body?.action === 'resend' ? 'resend' : 'test';

    const { data: settingsRow } = await adminClient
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

    if (action === 'resend' && body?.lead_id) {
      const { data: lead, error: leadErr } = await adminClient
        .from('leads')
        .select('*')
        .eq('id', String(body.lead_id))
        .single();

      if (leadErr || !lead) {
        return new Response(JSON.stringify({ error: 'Заявка не найдена.' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const dispatchResult = await dispatchNotifications(lead, settings, false);
      await adminClient
        .from('leads')
        .update({
          tg_status: dispatchResult.tg_status,
          email_status: dispatchResult.email_status,
          delivery_error: dispatchResult.delivery_error,
        })
        .eq('id', lead.id);

      return new Response(JSON.stringify({ ok: true, ...dispatchResult }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const testLead = {
      name: 'Тестовая заявка (проверка)',
      phone: '+7 (707) 000-00-00',
      email: settings.notify_email || 'test@akdana-career.kz',
      source: 'Админ-панель — Тест уведомлений',
      request_tag: 'Проверка связи',
      created_at: new Date().toISOString(),
    };

    const dispatchResult = await dispatchNotifications(testLead, settings, true);

    return new Response(JSON.stringify({ ok: true, ...dispatchResult }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
