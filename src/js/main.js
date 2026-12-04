import { fetchPublicContent } from './api.js';
import { renderLandingContent } from './content-loader.js';
import { DEFAULT_PUBLIC_CONTENT } from './default-data.js';
import { initForms, setFormContactsContext } from './forms.js';

let lastFocusedBeforeModal = null;

function openModalElement(modalEl) {
  if (!modalEl) return;
  lastFocusedBeforeModal = document.activeElement;
  modalEl.hidden = false;
  requestAnimationFrame(() => {
    modalEl.classList.add('is-open');
  });
  document.body.style.overflow = 'hidden';
}

function closeModalElement(modalEl) {
  if (!modalEl || modalEl.hidden) return;
  modalEl.classList.remove('is-open');
  window.setTimeout(() => {
    modalEl.hidden = true;
    const anyOpen = document.querySelector('.modal.is-open');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
    if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
      lastFocusedBeforeModal.focus();
      lastFocusedBeforeModal = null;
    }
  }, 200);
}

function openLeadModal(sourceLabel) {
  const modal = document.getElementById('lead-modal');
  const form = document.getElementById('modal-lead-form');
  const badge = document.getElementById('modal-source-badge');
  const statusBox = document.getElementById('modal-form-status');

  if (statusBox) statusBox.hidden = true;
  if (form) {
    form.dataset.source = sourceLabel || 'Модальная форма';
  }
  if (badge) {
    if (sourceLabel && sourceLabel.startsWith('Тариф:')) {
      badge.textContent = sourceLabel;
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  openModalElement(modal);
  window.setTimeout(() => {
    document.getElementById('modal-name')?.focus();
  }, 60);
}

function openLightbox(imageSrc, caption) {
  const modal = document.getElementById('lightbox-modal');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  if (img) {
    img.src = imageSrc;
    img.alt = caption || 'Сертификат';
  }
  if (cap) cap.textContent = caption || '';
  openModalElement(modal);
}

function bindModalTriggers() {
  document.querySelectorAll('[data-open-modal]').forEach((btn) => {
    if (btn.dataset.boundModal === 'true') return;
    btn.dataset.boundModal = 'true';
    btn.addEventListener('click', () => {
      closeMobileDrawer();
      openLeadModal(btn.dataset.source || 'Кнопка записи');
    });
  });

  document.querySelectorAll('[data-open-privacy]').forEach((btn) => {
    if (btn.dataset.boundPrivacy === 'true') return;
    btn.dataset.boundPrivacy = 'true';
    btn.addEventListener('click', () => {
      openModalElement(document.getElementById('privacy-modal'));
    });
  });
}

// Мобильное меню
const mobileDrawer = document.getElementById('mobile-drawer');
const burgerOpenBtn = document.getElementById('burger-open-btn');
const burgerCloseBtn = document.getElementById('burger-close-btn');

function openMobileDrawer() {
  if (!mobileDrawer) return;
  mobileDrawer.classList.add('is-open');
  mobileDrawer.setAttribute('aria-hidden', 'false');
  burgerOpenBtn?.setAttribute('aria-expanded', 'true');
  document.body.style.overflow = 'hidden';
}

function closeMobileDrawer() {
  if (!mobileDrawer) return;
  mobileDrawer.classList.remove('is-open');
  mobileDrawer.setAttribute('aria-hidden', 'true');
  burgerOpenBtn?.setAttribute('aria-expanded', 'false');
  if (!document.querySelector('.modal.is-open')) {
    document.body.style.overflow = '';
  }
}

function setupModalsAndDrawer() {
  burgerOpenBtn?.addEventListener('click', openMobileDrawer);
  burgerCloseBtn?.addEventListener('click', closeMobileDrawer);
  mobileDrawer?.addEventListener('click', (e) => {
    if (e.target === mobileDrawer || e.target.classList.contains('mobile-drawer__link')) {
      closeMobileDrawer();
    }
  });

  document.querySelectorAll('.modal').forEach((modal) => {
    const closeBtn = modal.querySelector('.modal-close');
    closeBtn?.addEventListener('click', () => closeModalElement(modal));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModalElement(modal);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMobileDrawer();
      document.querySelectorAll('.modal.is-open').forEach((m) => closeModalElement(m));
    }
  });
}

function setupScrollReveal() {
  const items = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -30px 0px' },
  );

  items.forEach((el) => observer.observe(el));
}

async function bootstrap() {
  const yearEl = document.getElementById('footer-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  setupModalsAndDrawer();
  setupScrollReveal();
  initForms();

  const callbacks = {
    onOpenLightbox: openLightbox,
    onRebindModalTriggers: bindModalTriggers,
  };

  const liveContent = await fetchPublicContent();
  renderLandingContent(liveContent, callbacks);
  setFormContactsContext(liveContent.contacts);

  // Живое обновление при редактировании в соседней вкладке /admin/ в демо-режиме
  window.addEventListener('storage', async (e) => {
    if (e.key === 'akdana_public_content_v1') {
      const updated = await fetchPublicContent();
      renderLandingContent(updated, callbacks);
      setFormContactsContext(updated.contacts);
    }
  });
}

bootstrap();
