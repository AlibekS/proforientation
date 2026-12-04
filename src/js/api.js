import { createClient } from '@supabase/supabase-js';
import { CONFIG } from './config.js';
import {
  DEFAULT_PUBLIC_CONTENT,
  DEMO_INITIAL_LEADS,
  DEMO_INITIAL_PRIVATE_SETTINGS,
} from './default-data.js';

const STORAGE_KEYS = {
  PUBLIC_CONTENT: 'akdana_public_content_v1',
  DEMO_LEADS: 'akdana_demo_leads_v1',
  DEMO_SETTINGS: 'akdana_demo_private_settings_v1',
  DEMO_SESSION: 'akdana_demo_admin_session_v1',
  LOGIN_ATTEMPTS: 'akdana_admin_login_attempts_v1',
};

let supabaseClient = null;
// Переход по ссылке «сброс пароля» из письма: Supabase шлёт событие PASSWORD_RECOVERY
let passwordRecoveryPending = false;
// user_id, для которого is_admin() уже подтверждён в этой вкладке
let confirmedAdminUserId = null;

function getSupabase() {
  if (CONFIG.IS_DEMO_MODE) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
    // Подписываемся сразу после создания клиента, до обработки токена из URL
    supabaseClient.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') passwordRecoveryPending = true;
      if (event === 'SIGNED_OUT') confirmedAdminUserId = null;
    });
  }
  return supabaseClient;
}

/**
 * Проверяет права администратора. Сетевая ошибка RPC — это исключение,
 * а не «не админ», чтобы не разлогинивать администратора при сбое связи.
 */
async function checkIsAdmin(sb, userId) {
  if (userId && confirmedAdminUserId === userId) return true;
  const { data, error } = await sb.rpc('is_admin');
  if (error) {
    throw new Error('Не удалось проверить права администратора. Проверьте соединение и попробуйте снова.');
  }
  if (data) confirmedAdminUserId = userId;
  return Boolean(data);
}

export function isPasswordRecoveryPending() {
  return passwordRecoveryPending;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function mergePublicContent(partial = {}) {
  const base = deepClone(DEFAULT_PUBLIC_CONTENT);
  for (const key of Object.keys(base)) {
    if (partial[key] !== undefined && partial[key] !== null) {
      if (Array.isArray(base[key]) || typeof base[key] !== 'object') {
        base[key] = partial[key];
      } else {
        base[key] = { ...base[key], ...partial[key] };
      }
    }
  }
  return base;
}

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : deepClone(fallback);
  } catch {
    return deepClone(fallback);
  }
}

function writeJsonStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// ---------- Публичный контент лендинга ----------

export async function fetchPublicContent() {
  if (CONFIG.IS_DEMO_MODE) {
    const saved = readJsonStorage(STORAGE_KEYS.PUBLIC_CONTENT, {});
    return mergePublicContent(saved);
  }

  try {
    const sb = getSupabase();
    const { data, error } = await sb.from('public_content').select('key, data');
    if (error || !data) {
      return deepClone(DEFAULT_PUBLIC_CONTENT);
    }
    const mapped = {};
    for (const row of data) {
      mapped[row.key] = row.data;
    }
    return mergePublicContent(mapped);
  } catch {
    return deepClone(DEFAULT_PUBLIC_CONTENT);
  }
}

// ---------- Отправка заявки с лендинга ----------

export async function submitLead(payload) {
  if (CONFIG.IS_DEMO_MODE) {
    await new Promise((r) => setTimeout(r, 450));
    const leads = readJsonStorage(STORAGE_KEYS.DEMO_LEADS, DEMO_INITIAL_LEADS);
    const newLead = {
      id: `lead-${Date.now()}`,
      name: payload.name,
      phone: payload.phone,
      email: payload.email,
      request_tag: payload.request_tag || '',
      source: payload.source || 'Лендинг',
      utm_source: payload.utm_source || '',
      utm_medium: payload.utm_medium || '',
      utm_campaign: payload.utm_campaign || '',
      page_url: payload.page_url || window.location.href,
      status: 'new',
      notes: '',
      tg_status: 'demo_ok',
      email_status: 'demo_ok',
      delivery_error: '',
      created_at: new Date().toISOString(),
    };
    const nextLeads = [newLead, ...leads];
    writeJsonStorage(STORAGE_KEYS.DEMO_LEADS, nextLeads);
    return { ok: true, id: newLead.id, demo: true };
  }

  const endpoint = `${CONFIG.FUNCTIONS_URL}/submit-lead`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: CONFIG.SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error || 'Не удалось отправить заявку. Попробуйте снова.');
  }
  return data;
}

// ---------- Авторизация администратора и ограничение попыток ----------

function checkRateLimit() {
  const state = readJsonStorage(STORAGE_KEYS.LOGIN_ATTEMPTS, { count: 0, lockedUntil: 0 });
  const now = Date.now();
  if (state.lockedUntil && now < state.lockedUntil) {
    const waitSec = Math.ceil((state.lockedUntil - now) / 1000);
    throw new Error(`Слишком много попыток входа. Повторите через ${waitSec} сек.`);
  }
  return state;
}

function recordLoginFailure() {
  const state = readJsonStorage(STORAGE_KEYS.LOGIN_ATTEMPTS, { count: 0, lockedUntil: 0 });
  const nextCount = (state.count || 0) + 1;
  const lockedUntil = nextCount >= 5 ? Date.now() + 60_000 : 0;
  writeJsonStorage(STORAGE_KEYS.LOGIN_ATTEMPTS, { count: nextCount >= 5 ? 0 : nextCount, lockedUntil });
}

function resetLoginAttempts() {
  localStorage.removeItem(STORAGE_KEYS.LOGIN_ATTEMPTS);
}

export async function getAdminSession() {
  if (CONFIG.IS_DEMO_MODE) {
    const sess = readJsonStorage(STORAGE_KEYS.DEMO_SESSION, null);
    return sess?.email ? sess : null;
  }

  const sb = getSupabase();
  const { data } = await sb.auth.getSession();
  const session = data?.session;
  if (!session?.user) return null;

  const isAdmin = await checkIsAdmin(sb, session.user.id);
  if (!isAdmin) {
    await sb.auth.signOut();
    return null;
  }

  return {
    email: session.user.email,
    accessToken: session.access_token,
    demo: false,
  };
}

export async function signInAdmin(email, password) {
  checkRateLimit();

  if (CONFIG.IS_DEMO_MODE) {
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail || !password || password.length < 4) {
      recordLoginFailure();
      throw new Error('Укажите e-mail и пароль (в демо-режиме подойдёт любой пароль от 4 символов или кнопка быстрого входа).');
    }
    resetLoginAttempts();
    const sess = { email: cleanEmail, demo: true, signedInAt: new Date().toISOString() };
    writeJsonStorage(STORAGE_KEYS.DEMO_SESSION, sess);
    return sess;
  }

  const sb = getSupabase();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error || !data?.session) {
    recordLoginFailure();
    throw new Error('Неверный e-mail или пароль.');
  }

  const isAdmin = await checkIsAdmin(sb, data.session.user.id);
  if (!isAdmin) {
    await sb.auth.signOut();
    recordLoginFailure();
    throw new Error('У этой учётной записи нет прав администратора.');
  }

  resetLoginAttempts();
  return {
    email: data.session.user.email,
    accessToken: data.session.access_token,
    demo: false,
  };
}

export async function signInDemoQuick() {
  if (!CONFIG.IS_DEMO_MODE) {
    throw new Error('Быстрый вход доступен только в демо-режиме.');
  }
  resetLoginAttempts();
  const sess = {
    email: 'akdana.demo@proforientation.local',
    demo: true,
    signedInAt: new Date().toISOString(),
  };
  writeJsonStorage(STORAGE_KEYS.DEMO_SESSION, sess);
  return sess;
}

export async function requestPasswordReset(email) {
  if (CONFIG.IS_DEMO_MODE) {
    return {
      ok: true,
      message: 'В демо-режиме восстановление пароля не требуется — используйте кнопку быстрого входа.',
    };
  }
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail) {
    throw new Error('Введите e-mail администратора для отправки ссылки сброса.');
  }
  const sb = getSupabase();
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await sb.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
  if (error) throw new Error(error.message);
  return { ok: true, message: 'Письмо со ссылкой для смены пароля отправлено на указанный e-mail.' };
}

export async function updateAdminPassword(newPassword) {
  if (CONFIG.IS_DEMO_MODE) {
    throw new Error('В демо-режиме смена пароля не требуется.');
  }
  const password = String(newPassword || '');
  if (password.length < 8) {
    throw new Error('Пароль должен содержать не менее 8 символов.');
  }
  const sb = getSupabase();
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw new Error(error.message);
  passwordRecoveryPending = false;
}

export async function signOutAdmin() {
  if (CONFIG.IS_DEMO_MODE) {
    localStorage.removeItem(STORAGE_KEYS.DEMO_SESSION);
    return;
  }
  const sb = getSupabase();
  confirmedAdminUserId = null;
  passwordRecoveryPending = false;
  await sb.auth.signOut();
}

// ---------- Мини-CRM заявок (только после авторизации) ----------

export async function fetchLeads() {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  if (CONFIG.IS_DEMO_MODE) {
    const leads = readJsonStorage(STORAGE_KEYS.DEMO_LEADS, DEMO_INITIAL_LEADS);
    return leads.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  const sb = getSupabase();
  const { data, error } = await sb
    .from('leads')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function updateLead(leadId, patch) {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  if (CONFIG.IS_DEMO_MODE) {
    const leads = readJsonStorage(STORAGE_KEYS.DEMO_LEADS, DEMO_INITIAL_LEADS);
    const updated = leads.map((item) => (item.id === leadId ? { ...item, ...patch } : item));
    writeJsonStorage(STORAGE_KEYS.DEMO_LEADS, updated);
    return updated.find((item) => item.id === leadId);
  }

  const sb = getSupabase();
  const { data, error } = await sb
    .from('leads')
    .update(patch)
    .eq('id', leadId)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function resendLeadNotification(leadId) {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  if (CONFIG.IS_DEMO_MODE) {
    await new Promise((r) => setTimeout(r, 350));
    await updateLead(leadId, { tg_status: 'demo_ok', email_status: 'demo_ok', delivery_error: '' });
    return {
      ok: true,
      tg_status: 'demo_ok',
      email_status: 'demo_ok',
      delivery_error: '',
      demo: true,
    };
  }

  const response = await fetch(`${CONFIG.FUNCTIONS_URL}/test-notify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.accessToken}`,
      apikey: CONFIG.SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ action: 'resend', lead_id: leadId }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error || 'Не удалось переотправить уведомление.');
  }
  return data;
}

// ---------- Закрытые настройки и уведомления ----------

export async function fetchPrivateSettings() {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  if (CONFIG.IS_DEMO_MODE) {
    return readJsonStorage(STORAGE_KEYS.DEMO_SETTINGS, DEMO_INITIAL_PRIVATE_SETTINGS);
  }

  const sb = getSupabase();
  const { data, error } = await sb
    .from('private_settings')
    .select('notify_email, telegram_chat_ids, enable_telegram, enable_email')
    .eq('id', 1)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return (
    data || {
      notify_email: '',
      telegram_chat_ids: '',
      enable_telegram: true,
      enable_email: true,
    }
  );
}

export async function savePrivateSettings(settings) {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  const payload = {
    notify_email: String(settings.notify_email || '').trim(),
    telegram_chat_ids: String(settings.telegram_chat_ids || '').trim(),
    enable_telegram: Boolean(settings.enable_telegram),
    enable_email: Boolean(settings.enable_email),
  };

  if (CONFIG.IS_DEMO_MODE) {
    writeJsonStorage(STORAGE_KEYS.DEMO_SETTINGS, payload);
    return payload;
  }

  const sb = getSupabase();
  const { error } = await sb
    .from('private_settings')
    .upsert({ id: 1, ...payload, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw new Error(error.message);
  return payload;
}

export async function sendTestNotification() {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  if (CONFIG.IS_DEMO_MODE) {
    await new Promise((r) => setTimeout(r, 400));
    const settings = await fetchPrivateSettings();
    return {
      ok: true,
      demo: true,
      tg_status: settings.enable_telegram ? 'demo_sent' : 'disabled',
      email_status: settings.enable_email ? 'demo_sent' : 'disabled',
      delivery_error: '',
      settings,
    };
  }

  const response = await fetch(`${CONFIG.FUNCTIONS_URL}/test-notify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.accessToken}`,
      apikey: CONFIG.SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ action: 'test' }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error || 'Не удалось выполнить тестовую отправку.');
  }
  return data;
}

// ---------- CMS контента и загрузка изображений ----------

export async function savePublicContentSection(key, dataValue) {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  if (CONFIG.IS_DEMO_MODE) {
    const saved = readJsonStorage(STORAGE_KEYS.PUBLIC_CONTENT, {});
    saved[key] = dataValue;
    writeJsonStorage(STORAGE_KEYS.PUBLIC_CONTENT, saved);
    return dataValue;
  }

  const sb = getSupabase();
  const { error } = await sb
    .from('public_content')
    .upsert({ key, data: dataValue, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
  return dataValue;
}

function fileToCompressedWebpDataUrl(file, maxWidth = 1000) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/webp', 0.82));
      };
      img.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Не удалось загрузить файл.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaFile(file) {
  const session = await getAdminSession();
  if (!session) throw new Error('Требуется авторизация.');

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Поддерживаются только изображения JPG, PNG или WebP.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Размер файла не должен превышать 5 МБ.');
  }

  if (CONFIG.IS_DEMO_MODE) {
    return fileToCompressedWebpDataUrl(file, 960);
  }

  const sb = getSupabase();
  const ext = file.name.split('.').pop()?.toLowerCase() || 'webp';
  const filePath = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error } = await sb.storage.from('media').upload(filePath, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(error.message);

  const { data } = sb.storage.from('media').getPublicUrl(filePath);
  return data.publicUrl;
}

export function resetDemoStore() {
  if (!CONFIG.IS_DEMO_MODE) return;
  localStorage.removeItem(STORAGE_KEYS.PUBLIC_CONTENT);
  localStorage.removeItem(STORAGE_KEYS.DEMO_LEADS);
  localStorage.removeItem(STORAGE_KEYS.DEMO_SETTINGS);
}
