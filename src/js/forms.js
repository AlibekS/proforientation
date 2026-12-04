import { submitLead } from './api.js';
import { CONFIG } from './config.js';

let currentContacts = {};

export function setFormContactsContext(contacts) {
  currentContacts = contacts || {};
}

function getUtmParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    utm_source: params.get('utm_source') || '',
    utm_medium: params.get('utm_medium') || '',
    utm_campaign: params.get('utm_campaign') || '',
  };
}

/**
 * Умная маска телефона:
 * - Сохраняет 10-значные казахстанские номера на 7xx (701..., 777...), не обрезая первую 7
 * - Поддерживает ввод с +7, с 8 и международные номера (+998, +44, +1 и т.д.)
 */
function attachSmartPhoneMask(input) {
  let prevValue = input.value || '';

  input.form?.addEventListener('reset', () => {
    prevValue = '';
  });

  input.addEventListener('input', (event) => {
    const raw = input.value;
    const isDelete = event?.inputType && event.inputType.startsWith('delete');
    const caret = input.selectionStart ?? raw.length;
    const caretAtEnd = caret >= raw.length;
    // Сколько цифр стоит слева от курсора — по ним восстановим позицию после форматирования
    const digitsBeforeCaret = raw.slice(0, caret).replace(/\D/g, '').length;

    if (!raw.trim() || (isDelete && raw.length <= 4)) {
      if (isDelete && raw.length <= 3) {
        input.value = '';
      }
      prevValue = input.value;
      return;
    }

    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      input.value = raw.startsWith('+') ? '+' : '';
      prevValue = input.value;
      return;
    }

    // Международный номер (начинается с + и не с +7)
    if (raw.startsWith('+') && !raw.startsWith('+7')) {
      input.value = '+' + digits.slice(0, 15);
      prevValue = input.value;
      return;
    }

    let local = '';
    if (prevValue === '') {
      if (raw === '+') {
        input.value = '+';
        prevValue = input.value;
        return;
      }
      if (raw === '+7' || raw === '8') {
        local = '';
      } else if (digits.length >= 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
        local = digits.slice(1, 11);
      } else {
        local = digits.slice(0, 10);
      }
    } else if (prevValue === '+' && raw === '+7') {
      local = '';
    } else if (raw.startsWith('+7')) {
      local = digits.slice(1, 11);
    } else if (digits.length >= 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
      local = digits.slice(1, 11);
    } else if (digits.startsWith('8')) {
      local = digits.slice(1, 11);
    } else {
      local = digits.slice(0, 10);
    }

    let formatted = '+7';
    if (local.length > 0) formatted += ` (${local.slice(0, 3)}`;
    // При удалении не дописываем закрывающую скобку обратно, иначе Backspace «застревает» на «)»
    if (local.length > 3 || (local.length === 3 && !isDelete)) formatted += ')';
    if (local.length > 3) formatted += ` ${local.slice(3, 6)}`;
    if (local.length > 6) formatted += `-${local.slice(6, 8)}`;
    if (local.length > 8) formatted += `-${local.slice(8, 10)}`;

    input.value = formatted;
    prevValue = formatted;

    if (!caretAtEnd && document.activeElement === input) {
      let pos = 0;
      let seen = 0;
      while (pos < formatted.length && seen < digitsBeforeCaret) {
        if (/\d/.test(formatted[pos])) seen += 1;
        pos += 1;
      }
      input.setSelectionRange(pos, pos);
    }
  });
}

function setFieldError(form, fieldName, message) {
  const errorEl = form.querySelector(`[data-error-for="${fieldName}"]`);
  const inputEl = form.querySelector(`[name="${fieldName}"]`);
  const fieldWrap = errorEl?.closest('.field') || inputEl?.closest('.field');

  if (errorEl) errorEl.textContent = message || '';
  if (fieldWrap) fieldWrap.classList.toggle('has-error', Boolean(message));
}

function validateForm(form) {
  let valid = true;

  const nameInput = form.querySelector('[name="name"]');
  const phoneInput = form.querySelector('[name="phone"]');
  const emailInput = form.querySelector('[name="email"]');
  const consentInput = form.querySelector('[name="consent"]');

  const name = (nameInput?.value || '').trim();
  const phone = (phoneInput?.value || '').trim();
  const phoneDigits = phone.replace(/\D/g, '');
  const email = (emailInput?.value || '').trim();
  const consent = Boolean(consentInput?.checked);

  if (name.length < 2 || name.length > 80) {
    setFieldError(form, 'name', 'Укажите имя (от 2 до 80 символов).');
    valid = false;
  } else {
    setFieldError(form, 'name', '');
  }

  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    setFieldError(form, 'phone', 'Введите корректный номер телефона (минимум 10 цифр).');
    valid = false;
  } else {
    setFieldError(form, 'phone', '');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    setFieldError(form, 'email', 'Проверьте корректность e-mail адреса.');
    valid = false;
  } else {
    setFieldError(form, 'email', '');
  }

  if (!consent) {
    setFieldError(form, 'consent', 'Необходимо подтвердить согласие на обработку данных.');
    valid = false;
  } else {
    setFieldError(form, 'consent', '');
  }

  return valid;
}

// Опциональная интеграция Cloudflare Turnstile при заданном VITE_TURNSTILE_SITE_KEY
const turnstileTokens = new Map();
let turnstileScriptPromise = null;

function loadTurnstileScript() {
  if (!CONFIG.TURNSTILE_SITE_KEY) return Promise.resolve(false);
  if (window.turnstile) return Promise.resolve(true);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

async function mountTurnstileWidgets() {
  if (!CONFIG.TURNSTILE_SITE_KEY) return;
  const loaded = await loadTurnstileScript();
  if (!loaded || !window.turnstile) return;

  document.querySelectorAll('.turnstile-slot').forEach((slot) => {
    if (slot.dataset.rendered === 'true') return;
    const key = slot.dataset.turnstileSlot || 'default';
    slot.dataset.rendered = 'true';
    const widgetId = window.turnstile.render(slot, {
      sitekey: CONFIG.TURNSTILE_SITE_KEY,
      theme: 'light',
      callback: (token) => turnstileTokens.set(key, token),
      'expired-callback': () => turnstileTokens.delete(key),
    });
    slot.dataset.widgetId = String(widgetId);
  });
}

function resetTurnstile(slotEl, slotKey) {
  turnstileTokens.delete(slotKey);
  if (window.turnstile && slotEl?.dataset.widgetId) {
    window.turnstile.reset(slotEl.dataset.widgetId);
  }
}

// Та же нормализация, что и для ссылок в подвале (content-loader.js)
function normalizeSocialUrl(url) {
  const val = String(url || '').trim();
  if (!val) return '';
  return val.startsWith('http') ? val : `https://${val}`;
}

function buildMessengerFallback() {
  const tg = normalizeSocialUrl(currentContacts.telegram);
  const wa = normalizeSocialUrl(currentContacts.whatsapp);
  const href = tg || wa;
  if (!href) return null;

  const wrap = document.createElement('span');
  const link = document.createElement('a');
  link.className = 'link-inline';
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = tg ? 'Telegram' : 'WhatsApp';
  wrap.append('Можно написать напрямую в ', link, '.');
  return wrap;
}

export function initForms() {
  mountTurnstileWidgets();

  document.querySelectorAll('.lead-form').forEach((form) => {
    const phoneInput = form.querySelector('[name="phone"]');
    if (phoneInput) attachSmartPhoneMask(phoneInput);

    // Очистка ошибки по мере ввода
    form.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('input', () => setFieldError(form, inp.name, ''));
      inp.addEventListener('change', () => setFieldError(form, inp.name, ''));
    });

    // Необязательные чипы темы запроса
    const chipButtons = form.querySelectorAll('.chip-btn');
    chipButtons.forEach((chip) => {
      chip.addEventListener('click', () => {
        const wasActive = chip.classList.contains('is-active');
        chipButtons.forEach((c) => c.classList.remove('is-active'));
        if (!wasActive) {
          chip.classList.add('is-active');
          form.dataset.requestTag = chip.dataset.chip || '';
        } else {
          form.dataset.requestTag = '';
        }
      });
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const statusBox = form.querySelector('.form-status');
      const submitBtn = form.querySelector('button[type="submit"]');
      if (statusBox) statusBox.hidden = true;

      if (!validateForm(form)) return;

      const honeypot = form.querySelector('[name="website_url"]')?.value || '';
      const slotEl = form.querySelector('.turnstile-slot');
      const slotKey = slotEl?.dataset.turnstileSlot || 'default';
      const turnstileToken = turnstileTokens.get(slotKey) || '';

      const originalLabel = submitBtn ? submitBtn.textContent : 'Отправить заявку';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Отправка…';
      }

      const utms = getUtmParams();
      const payload = {
        name: form.querySelector('[name="name"]').value.trim(),
        phone: form.querySelector('[name="phone"]').value.trim(),
        email: form.querySelector('[name="email"]').value.trim(),
        consent: Boolean(form.querySelector('[name="consent"]')?.checked),
        request_tag: form.dataset.requestTag || '',
        source: form.dataset.source || 'Лендинг',
        website_url: honeypot,
        turnstile_token: turnstileToken,
        page_url: window.location.href,
        submitted_at: new Date().toISOString(),
        ...utms,
      };

      try {
        await submitLead(payload);
        form.reset();
        form.dataset.requestTag = '';
        chipButtons.forEach((c) => c.classList.remove('is-active'));

        resetTurnstile(slotEl, slotKey);

        if (statusBox) {
          statusBox.className = 'form-status form-status--success';
          statusBox.textContent =
            'Спасибо! Заявка отправлена, Акдана свяжется с вами в ближайшее время.';
          statusBox.hidden = false;
        }
      } catch (err) {
        // Токен Turnstile одноразовый: сервер его уже израсходовал, нужен новый
        resetTurnstile(slotEl, slotKey);
        if (statusBox) {
          statusBox.className = 'form-status form-status--error';
          statusBox.textContent = `${err instanceof Error ? err.message : 'Не удалось отправить заявку.'} `;
          const fallback = buildMessengerFallback();
          if (fallback) statusBox.append(fallback);
          statusBox.hidden = false;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalLabel;
        }
      }
    });
  });
}
