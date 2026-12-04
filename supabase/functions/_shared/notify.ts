export interface LeadPayload {
  id?: string;
  name: string;
  phone: string;
  email: string;
  request_tag?: string;
  source?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  page_url?: string;
  created_at?: string;
}

export interface PrivateSettings {
  notify_email: string;
  telegram_chat_ids: string;
  enable_telegram: boolean;
  enable_email: boolean;
}

export interface DispatchResult {
  tg_status: string;
  email_status: string;
  delivery_error: string;
}

export function getCorsHeaders(origin: string | null): Record<string, string> {
  const rawAllowed = Deno.env.get('ALLOWED_ORIGINS') || '*';
  const allowedList = rawAllowed
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  let allowOrigin = '*';
  if (allowedList.length > 0 && !allowedList.includes('*')) {
    const cleanOrigin = (origin || '').trim().replace(/\/+$/, '');
    allowOrigin = allowedList.includes(cleanOrigin) ? cleanOrigin : allowedList[0];
  } else if (origin) {
    allowOrigin = origin;
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

export function isOriginAllowed(origin: string | null): boolean {
  const rawAllowed = (Deno.env.get('ALLOWED_ORIGINS') || '').trim();
  if (!rawAllowed || rawAllowed === '*') return true;
  if (!origin) return false;
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  const allowedList = rawAllowed
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return allowedList.includes(cleanOrigin);
}

export async function verifyTurnstile(token: string, remoteIp: string | null): Promise<boolean> {
  const secret = (Deno.env.get('TURNSTILE_SECRET_KEY') || '').trim();
  if (!secret) {
    // Если секрет не задан на этапе первичной настройки — не блокируем форму
    return true;
  }
  if (!token) return false;

  const formData = new FormData();
  formData.append('secret', secret);
  formData.append('response', token);
  if (remoteIp) formData.append('remoteip', remoteIp);

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: formData,
  });
  if (!response.ok) return false;
  const data = await response.json();
  return Boolean(data?.success);
}

function formatDateAlmaty(isoString?: string): string {
  const date = isoString ? new Date(isoString) : new Date();
  try {
    const formatted = new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Asia/Almaty',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return formatted.replace(',', '');
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatTelegramMessage(lead: LeadPayload, isTest = false): string {
  const lines = [
    isTest ? 'Тестовое уведомление с сайта' : 'Новая заявка с сайта',
    `Имя: ${lead.name}`,
    `Телефон: ${lead.phone}`,
    `E-mail: ${lead.email}`,
    `Источник: ${lead.source || 'Лендинг'}`,
  ];

  if (lead.request_tag) {
    lines.push(`Запрос: ${lead.request_tag}`);
  }
  lines.push(`Дата: ${formatDateAlmaty(lead.created_at)}`);

  const utms = [lead.utm_source, lead.utm_medium, lead.utm_campaign].filter(Boolean);
  if (utms.length > 0) {
    lines.push(`UTM: ${utms.join(' / ')}`);
  }

  return lines.join('\n');
}

async function sendTelegramNotifications(
  text: string,
  chatIdsRaw: string,
): Promise<{ ok: boolean; status: string; error?: string }> {
  const token = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
  if (!token) {
    return { ok: false, status: 'skipped_no_token', error: 'TELEGRAM_BOT_TOKEN не задан в Secrets' };
  }

  const chatIds = (chatIdsRaw || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  if (chatIds.length === 0) {
    return { ok: false, status: 'skipped_no_chat_id', error: 'Не указаны Telegram Chat ID в админке' };
  }

  const errors: string[] = [];
  let sentCount = 0;

  await Promise.all(
    chatIds.map(async (chatId) => {
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            disable_web_page_preview: true,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          errors.push(`TG(${chatId}): ${data?.description || res.status}`);
        } else {
          sentCount += 1;
        }
      } catch (err) {
        errors.push(`TG(${chatId}): ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );

  if (sentCount > 0 && errors.length === 0) {
    return { ok: true, status: 'sent' };
  }
  if (sentCount > 0) {
    return { ok: true, status: 'partial', error: errors.join('; ') };
  }
  return { ok: false, status: 'failed', error: errors.join('; ') };
}

async function sendEmailNotification(
  lead: LeadPayload,
  toEmail: string,
  isTest = false,
): Promise<{ ok: boolean; status: string; error?: string }> {
  const apiKey = (Deno.env.get('EMAIL_API_KEY') || '').trim();
  const provider = (Deno.env.get('EMAIL_PROVIDER') || 'resend').trim().toLowerCase();
  const fromAddress = (Deno.env.get('EMAIL_FROM') || 'Акдана · Профориентация <onboarding@resend.dev>').trim();

  if (!apiKey) {
    return { ok: false, status: 'skipped_no_key', error: 'EMAIL_API_KEY не задан в Secrets' };
  }
  if (!toEmail || !toEmail.includes('@')) {
    return { ok: false, status: 'skipped_no_email', error: 'Не указан E-mail для заявок в админке' };
  }

  const subject = isTest
    ? 'Тестовое уведомление — сайт профориентации'
    : `Новая заявка на консультацию: ${lead.name}`;
  const textBody = formatTelegramMessage(lead, isTest);

  try {
    if (provider === 'brevo') {
      const senderEmail = fromAddress.match(/<([^>]+)>/)?.[1] || fromAddress;
      const senderName = fromAddress.replace(/<[^>]+>/, '').trim() || 'Акдана · Профориентация';
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: toEmail }],
          subject,
          textContent: textBody,
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        return { ok: false, status: 'failed', error: `Brevo ${res.status}: ${body}` };
      }
      return { ok: true, status: 'sent' };
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [toEmail],
        subject,
        text: textBody,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      return { ok: false, status: 'failed', error: `Resend ${res.status}: ${body}` };
    }
    return { ok: true, status: 'sent' };
  } catch (err) {
    return { ok: false, status: 'failed', error: err instanceof Error ? err.message : String(err) };
  }
}

export async function dispatchNotifications(
  lead: LeadPayload,
  settings: PrivateSettings,
  isTest = false,
): Promise<DispatchResult> {
  const message = formatTelegramMessage(lead, isTest);

  const tgPromise = settings.enable_telegram
    ? sendTelegramNotifications(message, settings.telegram_chat_ids)
    : Promise.resolve({ ok: true, status: 'disabled', error: undefined });

  const emailPromise = settings.enable_email
    ? sendEmailNotification(lead, settings.notify_email, isTest)
    : Promise.resolve({ ok: true, status: 'disabled', error: undefined });

  const [tgOutcome, emailOutcome] = await Promise.allSettled([tgPromise, emailPromise]);

  const tgRes =
    tgOutcome.status === 'fulfilled'
      ? tgOutcome.value
      : { ok: false, status: 'failed', error: String(tgOutcome.reason) };

  const emailRes =
    emailOutcome.status === 'fulfilled'
      ? emailOutcome.value
      : { ok: false, status: 'failed', error: String(emailOutcome.reason) };

  const errors = [tgRes.error, emailRes.error].filter(Boolean);

  return {
    tg_status: tgRes.status,
    email_status: emailRes.status,
    delivery_error: errors.join(' | '),
  };
}
