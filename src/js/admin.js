import {
  fetchLeads,
  fetchPrivateSettings,
  fetchPublicContent,
  getAdminSession,
  isPasswordRecoveryPending,
  requestPasswordReset,
  resendLeadNotification,
  resetDemoStore,
  savePrivateSettings,
  savePublicContentSection,
  sendTestNotification,
  signInAdmin,
  signInDemoQuick,
  signOutAdmin,
  updateAdminPassword,
  updateLead,
  uploadMediaFile,
} from './api.js';
import { CONFIG, resolveAssetUrl } from './config.js';

const STATUS_LABELS = {
  new: 'Новая',
  in_progress: 'В работе',
  scheduled: 'Записан на консультацию',
  completed: 'Завершена',
  archived: 'Архив',
};

let allLeads = [];
let publicContent = null;
let currentCmsSection = 'hero';
// Несохранённый черновик текущего раздела CMS (списки тарифов/кейсов/FAQ/эксперт).
// Нужен, чтобы «Добавить»/«Удалить» не стирали правки и не меняли publicContent до сохранения.
let cmsDraft = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  const toast = document.getElementById('admin-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.hidden = true;
  }, 3000);
}

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function runSave(button, action, successMessage) {
  if (button) button.disabled = true;
  try {
    await action();
    showToast(successMessage);
  } catch (err) {
    showToast(err?.message || 'Не удалось сохранить изменения.');
  } finally {
    if (button) button.disabled = false;
  }
}

// ---------- Переключение вкладок ----------

function setupTabs() {
  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.adminTab;
      document.querySelectorAll('[data-admin-tab]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      ['crm', 'settings', 'cms'].forEach((name) => {
        const panel = document.getElementById(`tab-panel-${name}`);
        if (panel) panel.hidden = name !== target;
      });
    });
  });

  document.querySelectorAll('[data-cms-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentCmsSection = btn.dataset.cmsSection;
      cmsDraft = null;
      document.querySelectorAll('[data-cms-section]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderCmsEditor();
    });
  });
}

// ---------- Мини-CRM заявок ----------

function deliveryBadge(label, status) {
  const ok = ['sent', 'demo_ok', 'demo_sent'].includes(status);
  const neutral = ['pending', 'disabled', 'skipped_no_token', 'skipped_no_key', 'skipped_no_chat_id', 'skipped_no_email'].includes(status);
  const cls = ok ? 'delivery-badge--ok' : neutral ? 'delivery-badge--neutral' : 'delivery-badge--fail';
  const textMap = {
    sent: 'доставлено',
    demo_ok: 'демо OK',
    demo_sent: 'тест OK',
    pending: 'ожидание',
    disabled: 'выкл',
    skipped_no_token: 'нет бота',
    skipped_no_key: 'нет почты API',
    skipped_no_chat_id: 'нет Chat ID',
    skipped_no_email: 'нет e-mail',
    partial: 'частично',
    failed: 'ошибка',
  };
  return `<span class="delivery-badge ${cls}">${label}: ${escapeHtml(textMap[status] || status)}</span>`;
}

function renderCrmStats(leads) {
  const statsEl = document.getElementById('crm-stats');
  if (!statsEl) return;
  const total = leads.length;
  const fresh = leads.filter((l) => l.status === 'new').length;
  const scheduled = leads.filter((l) => l.status === 'scheduled').length;
  const completed = leads.filter((l) => l.status === 'completed').length;

  statsEl.innerHTML = `
    <div class="stat-box"><span>Всего заявок</span><strong>${total}</strong></div>
    <div class="stat-box"><span>Новых (ждут ответа)</span><strong>${fresh}</strong></div>
    <div class="stat-box"><span>Записаны</span><strong>${scheduled}</strong></div>
    <div class="stat-box"><span>Завершено</span><strong>${completed}</strong></div>
  `;
}

function getFilteredLeads() {
  const query = (document.getElementById('crm-search')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('crm-status-filter')?.value || 'all';

  return allLeads.filter((lead) => {
    const matchesStatus = statusFilter === 'all' || lead.status === statusFilter;
    const hay = `${lead.name} ${lead.phone} ${lead.email} ${lead.source} ${lead.request_tag}`.toLowerCase();
    const matchesQuery = !query || hay.includes(query);
    return matchesStatus && matchesQuery;
  });
}

function renderLeadsList() {
  const listEl = document.getElementById('crm-leads-list');
  if (!listEl) return;

  renderCrmStats(allLeads);
  const filtered = getFilteredLeads();

  if (filtered.length === 0) {
    listEl.innerHTML = `<p style="color: var(--text-muted); margin: 12px 0">Заявки не найдены.</p>`;
    return;
  }

  listEl.innerHTML = filtered
    .map(
      (lead) => `
    <article class="lead-item" data-lead-id="${escapeHtml(lead.id)}">
      <div>
        <h3 class="lead-item__name">${escapeHtml(lead.name)}</h3>
        <div class="lead-meta">
          <span><strong>Тел:</strong> <a href="tel:${escapeHtml(String(lead.phone).replace(/[^\d+]/g, ''))}">${escapeHtml(lead.phone)}</a></span>
          <span><strong>E-mail:</strong> <a href="mailto:${escapeHtml(lead.email)}">${escapeHtml(lead.email)}</a></span>
          <span><strong>Источник:</strong> ${escapeHtml(lead.source || 'Лендинг')}</span>
          ${lead.request_tag ? `<span><strong>Запрос:</strong> ${escapeHtml(lead.request_tag)}</span>` : ''}
          <span><strong>Дата:</strong> ${escapeHtml(formatDate(lead.created_at))}</span>
        </div>
        <div class="badge-row">
          ${deliveryBadge('TG', lead.tg_status)}
          ${deliveryBadge('Email', lead.email_status)}
        </div>
        ${lead.delivery_error ? `<div style="margin-top:6px;font-size:0.78rem;color:var(--error)">${escapeHtml(lead.delivery_error)}</div>` : ''}
      </div>

      <div class="field">
        <label>Статус заявки</label>
        <select class="lead-status-select" data-lead-id="${escapeHtml(lead.id)}">
          ${Object.entries(STATUS_LABELS)
            .map(
              ([val, label]) =>
                `<option value="${val}" ${lead.status === val ? 'selected' : ''}>${label}</option>`,
            )
            .join('')}
        </select>
        <button
          type="button"
          class="btn btn--secondary btn--sm lead-resend-btn"
          data-lead-id="${escapeHtml(lead.id)}"
          style="margin-top: 8px; align-self: flex-start"
        >
          Переотправить уведомление
        </button>
      </div>

      <div class="field">
        <label>Заметка по клиенту</label>
        <textarea class="lead-notes-input" data-lead-id="${escapeHtml(lead.id)}" placeholder="Комментарий, дата созвона…">${escapeHtml(lead.notes || '')}</textarea>
        <button
          type="button"
          class="btn btn--primary btn--sm lead-save-note-btn"
          data-lead-id="${escapeHtml(lead.id)}"
          style="align-self: flex-start"
        >
          Сохранить заметку
        </button>
      </div>
    </article>`,
    )
    .join('');

  listEl.querySelectorAll('.lead-status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const id = sel.dataset.leadId;
      const nextStatus = sel.value;
      const prevStatus = allLeads.find((l) => l.id === id)?.status;
      sel.disabled = true;
      try {
        await updateLead(id, { status: nextStatus });
        allLeads = allLeads.map((l) => (l.id === id ? { ...l, status: nextStatus } : l));
        renderCrmStats(allLeads);
        showToast('Статус заявки обновлён');
      } catch (err) {
        if (prevStatus) sel.value = prevStatus;
        showToast(err.message);
      } finally {
        sel.disabled = false;
      }
    });
  });

  listEl.querySelectorAll('.lead-save-note-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.leadId;
      const textarea = listEl.querySelector(`.lead-notes-input[data-lead-id="${id}"]`);
      const notes = textarea ? textarea.value : '';
      try {
        await updateLead(id, { notes });
        allLeads = allLeads.map((l) => (l.id === id ? { ...l, notes } : l));
        showToast('Заметка сохранена');
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  listEl.querySelectorAll('.lead-resend-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.leadId;
      btn.disabled = true;
      try {
        const res = await resendLeadNotification(id);
        allLeads = await fetchLeads();
        renderLeadsList();
        showToast(`Уведомление отправлено (TG: ${res.tg_status}, Email: ${res.email_status})`);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function exportLeadsCsv() {
  const rows = getFilteredLeads();
  const headers = ['Дата', 'Имя', 'Телефон', 'E-mail', 'Запрос', 'Источник', 'Статус', 'Заметка', 'UTM Source', 'UTM Medium', 'UTM Campaign'];
  const csvEscape = (v) => {
    let str = String(v ?? '');
    // Защита от CSV/formula injection в Excel/Sheets
    if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
    return `"${str.replace(/"/g, '""')}"`;
  };

  const lines = [
    headers.map(csvEscape).join(';'),
    ...rows.map((l) =>
      [
        formatDate(l.created_at),
        l.name,
        l.phone,
        l.email,
        l.request_tag,
        l.source,
        STATUS_LABELS[l.status] || l.status,
        l.notes,
        l.utm_source,
        l.utm_medium,
        l.utm_campaign,
      ]
        .map(csvEscape)
        .join(';'),
    ),
  ];

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `akdana-leads-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast('CSV-файл скачан');
}

// ---------- Настройки контактов и уведомлений ----------

async function hydrateSettingsTab(preloadedPrivateSettings) {
  const contacts = publicContent.contacts || {};
  document.getElementById('contact-phone').value = contacts.phone || '';
  document.getElementById('contact-email').value = contacts.email || '';
  document.getElementById('contact-telegram').value = contacts.telegram || '';
  document.getElementById('contact-whatsapp').value = contacts.whatsapp || '';
  document.getElementById('contact-instagram').value = contacts.instagram || '';

  const priv = preloadedPrivateSettings || (await fetchPrivateSettings());
  document.getElementById('notify-email').value = priv.notify_email || '';
  document.getElementById('telegram-chat-ids').value = priv.telegram_chat_ids || '';
  document.getElementById('enable-telegram').checked = priv.enable_telegram !== false;
  document.getElementById('enable-email').checked = priv.enable_email !== false;
}

function setupSettingsHandlers() {
  document.getElementById('public-contacts-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nextContacts = {
      phone: document.getElementById('contact-phone').value.trim(),
      email: document.getElementById('contact-email').value.trim(),
      telegram: document.getElementById('contact-telegram').value.trim(),
      whatsapp: document.getElementById('contact-whatsapp').value.trim(),
      instagram: document.getElementById('contact-instagram').value.trim(),
    };
    try {
      await savePublicContentSection('contacts', nextContacts);
      publicContent.contacts = nextContacts;
      showToast('Публичные контакты обновлены на сайте');
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('private-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      notify_email: document.getElementById('notify-email').value.trim(),
      telegram_chat_ids: document.getElementById('telegram-chat-ids').value.trim(),
      enable_telegram: document.getElementById('enable-telegram').checked,
      enable_email: document.getElementById('enable-email').checked,
    };
    try {
      await savePrivateSettings(payload);
      showToast('Настройки приёма заявок сохранены');
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('test-notify-btn')?.addEventListener('click', async () => {
    const resultBox = document.getElementById('test-notify-result');
    const btn = document.getElementById('test-notify-btn');
    btn.disabled = true;
    try {
      // Сохраняем текущие значения формы перед тестом
      await savePrivateSettings({
        notify_email: document.getElementById('notify-email').value.trim(),
        telegram_chat_ids: document.getElementById('telegram-chat-ids').value.trim(),
        enable_telegram: document.getElementById('enable-telegram').checked,
        enable_email: document.getElementById('enable-email').checked,
      });

      const res = await sendTestNotification();
      resultBox.className = 'alert alert--success';
      resultBox.innerHTML = res.demo
        ? `<strong>Демо-тест выполнен:</strong> Telegram: ${escapeHtml(res.tg_status)} · E-mail: ${escapeHtml(res.email_status)}. В боевом Supabase тестовое сообщение придёт на реальный бот и почту.`
        : `<strong>Результат доставки:</strong> Telegram: ${escapeHtml(res.tg_status)} · E-mail: ${escapeHtml(res.email_status)}. ${res.delivery_error ? escapeHtml(res.delivery_error) : ''}`;
      resultBox.hidden = false;
    } catch (err) {
      resultBox.className = 'alert alert--error';
      resultBox.textContent = err.message;
      resultBox.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- CMS контента ----------

function attachImageUploader(fileInput, previewImg, onUploaded) {
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      showToast('Загрузка изображения…');
      const url = await uploadMediaFile(file);
      if (previewImg) previewImg.src = resolveAssetUrl(url);
      onUploaded(url);
      showToast('Изображение загружено');
    } catch (err) {
      showToast(err.message);
    } finally {
      fileInput.value = '';
    }
  });
}

function renderCmsEditor() {
  const root = document.getElementById('cms-editor-root');
  if (!root || !publicContent) return;

  if (currentCmsSection === 'hero') {
    const hero = publicContent.hero;
    root.innerHTML = `
      <form id="cms-hero-form" class="form-grid">
        <div class="field">
          <label>Верхняя строка (kicker)</label>
          <input type="text" id="cms-hero-kicker" value="${escapeHtml(hero.kicker)}" />
        </div>
        <div class="field">
          <label>Главный заголовок (H1)</label>
          <input type="text" id="cms-hero-title" value="${escapeHtml(hero.title)}" />
        </div>
        <div class="field">
          <label>Подзаголовок</label>
          <textarea id="cms-hero-subtitle">${escapeHtml(hero.subtitle)}</textarea>
        </div>
        <div class="form-grid form-grid--2">
          <div class="field">
            <label>Текст кнопки CTA</label>
            <input type="text" id="cms-hero-cta" value="${escapeHtml(hero.ctaText)}" />
          </div>
          <div class="field">
            <label>Подпись под портретом</label>
            <input type="text" id="cms-hero-caption" value="${escapeHtml(hero.portraitCaptionText)}" />
          </div>
        </div>
        <div class="field">
          <label>Главный портрет (JPG/PNG/WebP до 5 МБ)</label>
          <div class="upload-row">
            <img id="cms-hero-preview" class="upload-preview" src="${escapeHtml(resolveAssetUrl(hero.portraitUrl))}" alt="Портрет" />
            <input type="file" id="cms-hero-file" accept="image/jpeg,image/png,image/webp" />
          </div>
        </div>
        <div>
          <button type="submit" class="btn btn--primary">Сохранить первый экран</button>
        </div>
      </form>
    `;

    let nextPortraitUrl = hero.portraitUrl;
    attachImageUploader(
      document.getElementById('cms-hero-file'),
      document.getElementById('cms-hero-preview'),
      (url) => {
        nextPortraitUrl = url;
      },
    );

    document.getElementById('cms-hero-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nextHero = {
        ...hero,
        kicker: document.getElementById('cms-hero-kicker').value.trim(),
        title: document.getElementById('cms-hero-title').value.trim(),
        subtitle: document.getElementById('cms-hero-subtitle').value.trim(),
        ctaText: document.getElementById('cms-hero-cta').value.trim(),
        portraitCaptionText: document.getElementById('cms-hero-caption').value.trim(),
        portraitUrl: nextPortraitUrl,
      };
      await runSave(
        e.submitter,
        async () => {
          await savePublicContentSection('hero', nextHero);
          publicContent.hero = nextHero;
        },
        'Первый экран сохранён',
      );
    });
    return;
  }

  if (currentCmsSection === 'method') {
    const edu = publicContent.educational;
    const sci = publicContent.science;
    root.innerHTML = `
      <form id="cms-method-form" class="form-grid">
        <h3>Познавательный блок</h3>
        <div class="field">
          <label>Заголовок познавательного блока</label>
          <input type="text" id="cms-edu-title" value="${escapeHtml(edu.title)}" />
        </div>
        <div class="field">
          <label>Вводный текст</label>
          <textarea id="cms-edu-lead">${escapeHtml(edu.lead)}</textarea>
        </div>
        ${edu.subblocks
          .map(
            (sb, idx) => `
          <div class="cms-item-box">
            <strong>Подблок ${idx + 1}</strong>
            <div class="form-grid" style="margin-top: 10px">
              <div class="field">
                <label>Заголовок</label>
                <input type="text" data-edu-title="${idx}" value="${escapeHtml(sb.title)}" />
              </div>
              <div class="field">
                <label>Текст</label>
                <textarea data-edu-text="${idx}">${escapeHtml(sb.text)}</textarea>
              </div>
              <div class="field">
                <label>Изображение подблока</label>
                <div class="upload-row">
                  <img class="upload-preview" data-edu-preview="${idx}" src="${escapeHtml(resolveAssetUrl(sb.imageUrl))}" alt="" />
                  <input type="file" data-edu-file="${idx}" accept="image/jpeg,image/png,image/webp" />
                </div>
              </div>
            </div>
          </div>`,
          )
          .join('')}

        <h3>Блок «Факты и научная база»</h3>
        <div class="field">
          <label>Заголовок блока научной базы</label>
          <input type="text" id="cms-sci-title" value="${escapeHtml(sci.title)}" />
        </div>
        <div class="field">
          <label>Подзаголовок</label>
          <textarea id="cms-sci-subtitle">${escapeHtml(sci.subtitle)}</textarea>
        </div>

        <div>
          <button type="submit" class="btn btn--primary">Сохранить разделы</button>
        </div>
      </form>
    `;

    const eduUrls = edu.subblocks.map((b) => b.imageUrl);
    edu.subblocks.forEach((_, idx) => {
      attachImageUploader(
        root.querySelector(`[data-edu-file="${idx}"]`),
        root.querySelector(`[data-edu-preview="${idx}"]`),
        (url) => {
          eduUrls[idx] = url;
        },
      );
    });

    document.getElementById('cms-method-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nextEdu = {
        ...edu,
        title: document.getElementById('cms-edu-title').value.trim(),
        lead: document.getElementById('cms-edu-lead').value.trim(),
        subblocks: edu.subblocks.map((sb, idx) => ({
          ...sb,
          title: root.querySelector(`[data-edu-title="${idx}"]`).value.trim(),
          text: root.querySelector(`[data-edu-text="${idx}"]`).value.trim(),
          imageUrl: eduUrls[idx],
        })),
      };
      const nextSci = {
        ...sci,
        title: document.getElementById('cms-sci-title').value.trim(),
        subtitle: document.getElementById('cms-sci-subtitle').value.trim(),
      };
      await runSave(
        e.submitter,
        async () => {
          await savePublicContentSection('educational', nextEdu);
          publicContent.educational = nextEdu;
          await savePublicContentSection('science', nextSci);
          publicContent.science = nextSci;
        },
        'Познавательный блок и научная база обновлены',
      );
    });
    return;
  }

  if (currentCmsSection === 'tariffs') {
    const tariffs = cmsDraft || publicContent.tariffs || [];
    root.innerHTML = `
      <div id="cms-tariffs-items">
        ${tariffs
          .map(
            (t, idx) => `
          <div class="cms-item-box" data-tariff-idx="${idx}">
            <div class="cms-item-head">
              <strong>Тариф ${idx + 1}: ${escapeHtml(t.title)}</strong>
              <button type="button" class="btn btn--danger btn--sm cms-del-tariff" data-idx="${idx}">Удалить</button>
            </div>
            <div class="form-grid form-grid--2">
              <div class="field">
                <label>Название формата</label>
                <input type="text" data-t-field="title" value="${escapeHtml(t.title)}" />
              </div>
              <div class="field">
                <label>Цена (например, 45 000 ₸)</label>
                <input type="text" data-t-field="price" value="${escapeHtml(t.price)}" />
              </div>
              <div class="field">
                <label>Бейдж (подзаголовок)</label>
                <input type="text" data-t-field="badge" value="${escapeHtml(t.badge)}" />
              </div>
              <div class="field">
                <label>Длительность</label>
                <input type="text" data-t-field="duration" value="${escapeHtml(t.duration)}" />
              </div>
            </div>
            <div class="field" style="margin-top: 12px">
              <label>Описание</label>
              <textarea data-t-field="description">${escapeHtml(t.description)}</textarea>
            </div>
            <div class="field" style="margin-top: 12px">
              <label>Что входит (каждый пункт с новой строки)</label>
              <textarea data-t-field="features">${escapeHtml((t.features || []).join('\n'))}</textarea>
            </div>
            <div style="display: flex; gap: 20px; margin-top: 12px; flex-wrap: wrap">
              <label class="switch-row">
                <input type="checkbox" data-t-field="visible" ${t.visible !== false ? 'checked' : ''} />
                <span>Показывать на сайте</span>
              </label>
              <label class="switch-row">
                <input type="checkbox" data-t-field="featured" ${t.featured ? 'checked' : ''} />
                <span>Выделить как основной</span>
              </label>
            </div>
          </div>`,
          )
          .join('')}
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 12px">
        <button type="button" class="btn btn--secondary" id="cms-add-tariff-btn">+ Добавить тариф</button>
        <button type="button" class="btn btn--primary" id="cms-save-tariffs-btn">Сохранить тарифы</button>
      </div>
    `;

    const readTariffs = () =>
      Array.from(root.querySelectorAll('[data-tariff-idx]')).map((box, idx) => {
        const prev = tariffs[idx] || {};
        return {
          id: prev.id || `tariff-${idx}`,
          title: box.querySelector('[data-t-field="title"]').value.trim(),
          price: box.querySelector('[data-t-field="price"]').value.trim(),
          badge: box.querySelector('[data-t-field="badge"]').value.trim(),
          duration: box.querySelector('[data-t-field="duration"]').value.trim(),
          description: box.querySelector('[data-t-field="description"]').value.trim(),
          features: box
            .querySelector('[data-t-field="features"]')
            .value.split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          visible: box.querySelector('[data-t-field="visible"]').checked,
          featured: box.querySelector('[data-t-field="featured"]').checked,
        };
      });

    root.querySelectorAll('.cms-del-tariff').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        cmsDraft = readTariffs();
        cmsDraft.splice(idx, 1);
        renderCmsEditor();
      });
    });

    document.getElementById('cms-add-tariff-btn')?.addEventListener('click', () => {
      cmsDraft = readTariffs();
      cmsDraft.push({
        id: `tariff-${Date.now()}`,
        badge: 'Новый формат',
        title: 'Индивидуальная консультация',
        price: '40 000 ₸',
        duration: '90 минут',
        description: 'Описание формата консультации.',
        features: ['Предварительная диагностика', 'Разбор на сессии', 'Письменная карта'],
        featured: false,
        visible: true,
      });
      renderCmsEditor();
    });

    document.getElementById('cms-save-tariffs-btn')?.addEventListener('click', async (e) => {
      const nextTariffs = readTariffs();
      await runSave(
        e.currentTarget,
        async () => {
          await savePublicContentSection('tariffs', nextTariffs);
          publicContent.tariffs = nextTariffs;
          cmsDraft = null;
        },
        'Тарифы сохранены и обновлены на сайте',
      );
    });
    return;
  }

  if (currentCmsSection === 'expert') {
    const expert = cmsDraft || publicContent.expert;
    root.innerHTML = `
      <form id="cms-expert-form" class="form-grid">
        <div class="form-grid form-grid--2">
          <div class="field">
            <label>Имя специалиста</label>
            <input type="text" id="cms-expert-name" value="${escapeHtml(expert.name)}" />
          </div>
          <div class="field">
            <label>Специализация / роль</label>
            <input type="text" id="cms-expert-role" value="${escapeHtml(expert.role)}" />
          </div>
        </div>
        <div class="field">
          <label>О себе и подходе</label>
          <textarea id="cms-expert-bio">${escapeHtml(expert.bio)}</textarea>
        </div>
        <div class="field">
          <label>Принципы работы (каждый с новой строки)</label>
          <textarea id="cms-expert-principles">${escapeHtml((expert.principles || []).join('\n'))}</textarea>
        </div>
        <div class="field">
          <label>Квалификация и образование (каждый пункт с новой строки)</label>
          <textarea id="cms-expert-edu">${escapeHtml((expert.education || []).join('\n'))}</textarea>
        </div>
        <div class="field">
          <label>Фото в разделе «Об эксперте»</label>
          <div class="upload-row">
            <img id="cms-expert-preview" class="upload-preview" src="${escapeHtml(resolveAssetUrl(expert.portraitUrl))}" alt="" />
            <input type="file" id="cms-expert-file" accept="image/jpeg,image/png,image/webp" />
          </div>
        </div>
        <h3>Сертификаты и дипломы</h3>
        <div>
          ${(expert.certificates || [])
            .map(
              (c, idx) => `
            <div class="cms-item-box" data-cert-idx="${idx}">
              <div class="cms-item-head">
                <strong>Сертификат ${idx + 1}</strong>
                <button type="button" class="btn btn--danger btn--sm cms-del-cert" data-idx="${idx}">Удалить</button>
              </div>
              <div class="field">
                <label>Подпись к сертификату</label>
                <input type="text" data-cert-title="${idx}" value="${escapeHtml(c.title)}" />
              </div>
              <div class="upload-row" style="margin-top: 10px">
                <img class="upload-preview" data-cert-preview="${idx}" src="${escapeHtml(resolveAssetUrl(c.imageUrl))}" alt="" />
                <input type="file" data-cert-file="${idx}" accept="image/jpeg,image/png,image/webp" />
              </div>
            </div>`,
            )
            .join('')}
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 12px">
          <button type="button" class="btn btn--secondary" id="cms-add-cert-btn">+ Добавить сертификат</button>
          <button type="submit" class="btn btn--primary">Сохранить раздел об эксперте</button>
        </div>
      </form>
    `;

    let nextPortrait = expert.portraitUrl;
    const certUrls = (expert.certificates || []).map((c) => c.imageUrl);

    attachImageUploader(
      document.getElementById('cms-expert-file'),
      document.getElementById('cms-expert-preview'),
      (url) => {
        nextPortrait = url;
      },
    );

    (expert.certificates || []).forEach((_, idx) => {
      attachImageUploader(
        root.querySelector(`[data-cert-file="${idx}"]`),
        root.querySelector(`[data-cert-preview="${idx}"]`),
        (url) => {
          certUrls[idx] = url;
        },
      );
    });

    const readExpert = () => ({
      ...expert,
      name: document.getElementById('cms-expert-name').value.trim(),
      role: document.getElementById('cms-expert-role').value.trim(),
      bio: document.getElementById('cms-expert-bio').value.trim(),
      principles: document
        .getElementById('cms-expert-principles')
        .value.split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      education: document
        .getElementById('cms-expert-edu')
        .value.split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      portraitUrl: nextPortrait,
      certificates: (expert.certificates || []).map((c, idx) => ({
        id: c.id,
        title: root.querySelector(`[data-cert-title="${idx}"]`)?.value.trim() || c.title,
        imageUrl: certUrls[idx] || c.imageUrl,
      })),
    });

    root.querySelectorAll('.cms-del-cert').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsDraft = readExpert();
        cmsDraft.certificates.splice(Number(btn.dataset.idx), 1);
        renderCmsEditor();
      });
    });

    document.getElementById('cms-add-cert-btn')?.addEventListener('click', () => {
      cmsDraft = readExpert();
      cmsDraft.certificates.push({
        id: `cert-${Date.now()}`,
        title: 'Новый сертификат',
        imageUrl: 'img/cert-1.webp',
      });
      renderCmsEditor();
    });

    document.getElementById('cms-expert-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nextExpert = readExpert();
      await runSave(
        e.submitter,
        async () => {
          await savePublicContentSection('expert', nextExpert);
          publicContent.expert = nextExpert;
          cmsDraft = null;
        },
        'Раздел «Об эксперте» сохранён',
      );
    });
    return;
  }

  if (currentCmsSection === 'cases') {
    const cases = cmsDraft || publicContent.cases || [];
    root.innerHTML = `
      <div>
        ${cases
          .map(
            (c, idx) => `
          <div class="cms-item-box" data-case-idx="${idx}">
            <div class="cms-item-head">
              <strong>Кейс ${idx + 1}: ${escapeHtml(c.client)}</strong>
              <button type="button" class="btn btn--danger btn--sm cms-del-case" data-idx="${idx}">Удалить</button>
            </div>
            <div class="form-grid form-grid--2">
              <div class="field">
                <label>Сегмент / метка</label>
                <input type="text" data-c-field="segment" value="${escapeHtml(c.segment)}" />
              </div>
              <div class="field">
                <label>Имя клиента и город</label>
                <input type="text" data-c-field="client" value="${escapeHtml(c.client)}" />
              </div>
            </div>
            <div class="field" style="margin-top: 10px">
              <label>Цитата клиента</label>
              <textarea data-c-field="quote">${escapeHtml(c.quote)}</textarea>
            </div>
            <div class="field" style="margin-top: 10px">
              <label>С чем пришли</label>
              <textarea data-c-field="cameWith">${escapeHtml(c.cameWith)}</textarea>
            </div>
            <div class="field" style="margin-top: 10px">
              <label>Что разобрали</label>
              <textarea data-c-field="analyzed">${escapeHtml(c.analyzed)}</textarea>
            </div>
            <div class="field" style="margin-top: 10px">
              <label>К чему пришли</label>
              <textarea data-c-field="result">${escapeHtml(c.result)}</textarea>
            </div>
          </div>`,
          )
          .join('')}
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 12px">
        <button type="button" class="btn btn--secondary" id="cms-add-case-btn">+ Добавить кейс</button>
        <button type="button" class="btn btn--primary" id="cms-save-cases-btn">Сохранить кейсы</button>
      </div>
    `;

    const readCases = () =>
      Array.from(root.querySelectorAll('[data-case-idx]')).map((box, idx) => ({
        id: cases[idx]?.id || `case-${idx}`,
        segment: box.querySelector('[data-c-field="segment"]').value.trim(),
        client: box.querySelector('[data-c-field="client"]').value.trim(),
        quote: box.querySelector('[data-c-field="quote"]').value.trim(),
        cameWith: box.querySelector('[data-c-field="cameWith"]').value.trim(),
        analyzed: box.querySelector('[data-c-field="analyzed"]').value.trim(),
        result: box.querySelector('[data-c-field="result"]').value.trim(),
      }));

    root.querySelectorAll('.cms-del-case').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsDraft = readCases();
        cmsDraft.splice(Number(btn.dataset.idx), 1);
        renderCmsEditor();
      });
    });

    document.getElementById('cms-add-case-btn')?.addEventListener('click', () => {
      cmsDraft = readCases();
      cmsDraft.push({
        id: `case-${Date.now()}`,
        segment: 'Взрослый · Консультация',
        quote: '«Цитата клиента после консультации».',
        client: 'Имя, город',
        cameWith: 'Исходный запрос клиента.',
        analyzed: 'Что выявили на диагностике.',
        result: 'Принятое решение и план шагов.',
      });
      renderCmsEditor();
    });

    document.getElementById('cms-save-cases-btn')?.addEventListener('click', async (e) => {
      const nextCases = readCases();
      await runSave(
        e.currentTarget,
        async () => {
          await savePublicContentSection('cases', nextCases);
          publicContent.cases = nextCases;
          cmsDraft = null;
        },
        'Кейсы и отзывы сохранены',
      );
    });
    return;
  }

  if (currentCmsSection === 'faq') {
    const faq = cmsDraft || publicContent.faq || [];
    root.innerHTML = `
      <div>
        ${faq
          .map(
            (f, idx) => `
          <div class="cms-item-box" data-faq-idx="${idx}">
            <div class="cms-item-head">
              <strong>Вопрос ${idx + 1}</strong>
              <button type="button" class="btn btn--danger btn--sm cms-del-faq" data-idx="${idx}">Удалить</button>
            </div>
            <div class="field">
              <label>Вопрос</label>
              <input type="text" data-f-field="question" value="${escapeHtml(f.question)}" />
            </div>
            <div class="field" style="margin-top: 10px">
              <label>Ответ</label>
              <textarea data-f-field="answer">${escapeHtml(f.answer)}</textarea>
            </div>
          </div>`,
          )
          .join('')}
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 12px">
        <button type="button" class="btn btn--secondary" id="cms-add-faq-btn">+ Добавить вопрос</button>
        <button type="button" class="btn btn--primary" id="cms-save-faq-btn">Сохранить FAQ</button>
      </div>
    `;

    const readFaq = () =>
      Array.from(root.querySelectorAll('[data-faq-idx]')).map((box, idx) => ({
        id: faq[idx]?.id || `faq-${idx}`,
        question: box.querySelector('[data-f-field="question"]').value.trim(),
        answer: box.querySelector('[data-f-field="answer"]').value.trim(),
      }));

    root.querySelectorAll('.cms-del-faq').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmsDraft = readFaq();
        cmsDraft.splice(Number(btn.dataset.idx), 1);
        renderCmsEditor();
      });
    });

    document.getElementById('cms-add-faq-btn')?.addEventListener('click', () => {
      cmsDraft = readFaq();
      cmsDraft.push({
        id: `faq-${Date.now()}`,
        question: 'Новый вопрос',
        answer: 'Подробный ответ на вопрос.',
      });
      renderCmsEditor();
    });

    document.getElementById('cms-save-faq-btn')?.addEventListener('click', async (e) => {
      const nextFaq = readFaq();
      await runSave(
        e.currentTarget,
        async () => {
          await savePublicContentSection('faq', nextFaq);
          publicContent.faq = nextFaq;
          cmsDraft = null;
        },
        'Раздел FAQ обновлён',
      );
    });
  }
}

// ---------- Жизненный цикл входа и загрузки данных ----------

async function enterAuthorizedApp(session) {
  // Сначала загружаем данные: при ошибке остаёмся на экране входа, где её видно
  const [nextContent, nextLeads, privateSettings] = await Promise.all([
    fetchPublicContent(),
    fetchLeads(),
    fetchPrivateSettings(),
  ]);
  publicContent = nextContent;
  allLeads = nextLeads;
  cmsDraft = null;

  document.getElementById('admin-auth-view').hidden = true;
  document.getElementById('admin-app-view').hidden = false;

  const badge = document.getElementById('admin-mode-badge');
  const emailSpan = document.getElementById('admin-user-email');
  const resetBtn = document.getElementById('reset-demo-btn');

  if (badge) {
    badge.textContent = CONFIG.IS_DEMO_MODE ? 'Демо-режим' : 'Supabase Live';
    badge.className = `mode-pill ${CONFIG.IS_DEMO_MODE ? 'mode-pill--demo' : 'mode-pill--live'}`;
  }
  if (emailSpan) emailSpan.textContent = session.email;
  if (resetBtn) resetBtn.hidden = !CONFIG.IS_DEMO_MODE;

  renderLeadsList();
  await hydrateSettingsTab(privateSettings);
  renderCmsEditor();
}

function showLoginView() {
  document.getElementById('admin-app-view').hidden = true;
  document.getElementById('admin-auth-view').hidden = false;
  document.getElementById('admin-login-form').hidden = false;
  document.getElementById('admin-recovery-form').hidden = true;
  const demoBanner = document.getElementById('auth-demo-banner');
  if (demoBanner) demoBanner.hidden = !CONFIG.IS_DEMO_MODE;
}

function showPasswordRecoveryView() {
  document.getElementById('admin-app-view').hidden = true;
  document.getElementById('admin-auth-view').hidden = false;
  document.getElementById('admin-login-form').hidden = true;
  document.getElementById('admin-recovery-form').hidden = false;
  document.getElementById('auth-demo-banner').hidden = true;
}

function showAuthError(message) {
  const errBox = document.getElementById('auth-error-box');
  if (!errBox) return;
  errBox.textContent = message;
  errBox.hidden = false;
}

async function initAdmin() {
  setupTabs();

  document.getElementById('crm-search')?.addEventListener('input', renderLeadsList);
  document.getElementById('crm-status-filter')?.addEventListener('change', renderLeadsList);
  document.getElementById('crm-export-csv-btn')?.addEventListener('click', exportLeadsCsv);

  setupSettingsHandlers();

  document.getElementById('reset-demo-btn')?.addEventListener('click', async () => {
    resetDemoStore();
    cmsDraft = null;
    publicContent = await fetchPublicContent();
    allLeads = await fetchLeads();
    renderLeadsList();
    await hydrateSettingsTab();
    renderCmsEditor();
    showToast('Демо-данные возвращены к исходным');
  });

  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    await signOutAdmin();
    allLeads = [];
    showLoginView();
  });

  document.getElementById('demo-quick-login-btn')?.addEventListener('click', async () => {
    try {
      const sess = await signInDemoQuick();
      await enterAuthorizedApp(sess);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('forgot-password-btn')?.addEventListener('click', async () => {
    const errBox = document.getElementById('auth-error-box');
    const okBox = document.getElementById('auth-success-box');
    errBox.hidden = true;
    okBox.hidden = true;
    try {
      const res = await requestPasswordReset(document.getElementById('login-email').value);
      okBox.textContent = res.message;
      okBox.hidden = false;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });

  document.getElementById('admin-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('auth-error-box');
    const okBox = document.getElementById('auth-success-box');
    const submitBtn = document.getElementById('login-submit-btn');
    errBox.hidden = true;
    okBox.hidden = true;
    submitBtn.disabled = true;

    try {
      const email = document.getElementById('login-email').value;
      const password = document.getElementById('login-password').value;
      const sess = await signInAdmin(email, password);
      await enterAuthorizedApp(sess);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('admin-recovery-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('recovery-error-box');
    const submitBtn = document.getElementById('recovery-submit-btn');
    errBox.hidden = true;
    const password = document.getElementById('recovery-password').value;
    const confirm = document.getElementById('recovery-password-confirm').value;
    if (password !== confirm) {
      errBox.textContent = 'Пароли не совпадают.';
      errBox.hidden = false;
      return;
    }
    submitBtn.disabled = true;
    try {
      await updateAdminPassword(password);
      // Убираем токены восстановления из адресной строки
      window.history.replaceState(null, '', window.location.pathname);
      const sess = await getAdminSession();
      if (!sess) throw new Error('Сессия недействительна. Войдите с новым паролем.');
      await enterAuthorizedApp(sess);
      showToast('Новый пароль сохранён');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  let existingSession = null;
  try {
    existingSession = await getAdminSession();
    if (existingSession && isPasswordRecoveryPending()) {
      showPasswordRecoveryView();
      return;
    }
    if (existingSession) {
      await enterAuthorizedApp(existingSession);
      return;
    }
    showLoginView();
  } catch (err) {
    showLoginView();
    showAuthError(err?.message || 'Не удалось загрузить данные админ-панели.');
  }
}

initAdmin();
