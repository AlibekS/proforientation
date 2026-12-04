import { CONFIG, resolveAssetUrl } from './config.js';
import { DEFAULT_PUBLIC_CONTENT } from './default-data.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const AUDIENCE_ICONS = [
  `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`,
  `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`,
  `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`,
  `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>`,
];

function setText(id, text) {
  const el = document.getElementById(id);
  if (el && text !== undefined && text !== null) {
    el.textContent = text;
  }
}

function updateSeoUrls() {
  const baseUrl = CONFIG.SITE_URL || window.location.origin + CONFIG.SITE_BASE.replace(/\/$/, '');
  const canonical = document.getElementById('canonical-link');
  if (canonical) {
    canonical.href = `${baseUrl}/`;
  }
  const ogImage = document.querySelector('meta[property="og:image"]');
  if (ogImage) {
    ogImage.setAttribute('content', `${baseUrl}/img/og-cover.webp`);
  }
}

export function renderLandingContent(content = DEFAULT_PUBLIC_CONTENT, callbacks = {}) {
  updateSeoUrls();

  // Hero
  const hero = content.hero || DEFAULT_PUBLIC_CONTENT.hero;
  setText('hero-kicker', hero.kicker);
  setText('hero-title', hero.title);
  setText('hero-subtitle', hero.subtitle);
  setText('hero-cta-btn', hero.ctaText || 'Записаться на консультацию');
  setText('hero-secondary-link', hero.secondaryCtaText || 'Посмотреть пример результата');
  setText('hero-caption-title', hero.portraitCaptionTitle || 'Акдана');
  setText('hero-caption-text', hero.portraitCaptionText || '');

  const heroImg = document.getElementById('hero-portrait-img');
  if (heroImg && hero.portraitUrl) {
    heroImg.src = resolveAssetUrl(hero.portraitUrl);
  }

  const highlightsEl = document.getElementById('hero-highlights');
  if (highlightsEl && Array.isArray(hero.highlights)) {
    highlightsEl.innerHTML = hero.highlights
      .map(
        (item) => `
      <div>
        <span class="hero-highlight__label">${escapeHtml(item.label)}</span>
        <span class="hero-highlight__value">${escapeHtml(item.value)}</span>
      </div>`,
      )
      .join('');
  }

  // 3. Для кого эта консультация
  const audiencesEl = document.getElementById('audiences-list');
  if (audiencesEl && Array.isArray(content.audiences)) {
    audiencesEl.innerHTML = content.audiences
      .map(
        (item, idx) => `
      <article class="audience-card">
        <div class="audience-card__top">
          <div class="audience-icon" aria-hidden="true">
            ${AUDIENCE_ICONS[idx % AUDIENCE_ICONS.length]}
          </div>
          <span class="audience-tag">${escapeHtml(item.tag)}</span>
        </div>
        <h3 class="h3">${escapeHtml(item.title)}</h3>
        <p class="audience-card__text">${escapeHtml(item.text)}</p>
        <p class="audience-card__outcome">${escapeHtml(item.outcome)}</p>
      </article>`,
      )
      .join('');
  }

  // 4. Познавательный блок
  const edu = content.educational || DEFAULT_PUBLIC_CONTENT.educational;
  setText('edu-eyebrow', edu.eyebrow);
  setText('edu-title', edu.title);
  setText('edu-lead', edu.lead);
  if (edu.ctaBanner) {
    setText('edu-cta-title', edu.ctaBanner.title);
    setText('edu-cta-subtitle', edu.ctaBanner.subtitle);
    setText('edu-cta-btn', edu.ctaBanner.buttonText);
  }

  const eduStackEl = document.getElementById('edu-subblocks');
  if (eduStackEl && Array.isArray(edu.subblocks)) {
    eduStackEl.innerHTML = edu.subblocks
      .map((block, idx) => {
        const isReverse = idx % 2 === 1;
        const pointsHtml = Array.isArray(block.points)
          ? `<ul class="edu-points">${block.points.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
          : '';
        return `
        <article class="edu-row ${isReverse ? 'edu-row--reverse' : ''}">
          <div>
            <span class="edu-label">${escapeHtml(block.label)}</span>
            <h3 class="h3">${escapeHtml(block.title)}</h3>
            <p class="edu-text">${escapeHtml(block.text)}</p>
            ${pointsHtml}
          </div>
          <div class="edu-media">
            <img
              src="${escapeHtml(resolveAssetUrl(block.imageUrl))}"
              alt="${escapeHtml(block.imageAlt || block.title)}"
              width="960"
              height="716"
              loading="lazy"
            />
          </div>
        </article>`;
      })
      .join('');
  }

  // 5. Научная база
  const science = content.science || DEFAULT_PUBLIC_CONTENT.science;
  setText('science-eyebrow', science.eyebrow);
  setText('science-title', science.title);
  setText('science-subtitle', science.subtitle);

  const scienceEl = document.getElementById('science-list');
  if (scienceEl && Array.isArray(science.items)) {
    scienceEl.innerHTML = science.items
      .map(
        (item, idx) => `
      <article class="science-card">
        <span class="science-badge">${escapeHtml(item.badge)}</span>
        <h3 class="h3">${escapeHtml(item.title)}</h3>
        <p class="science-summary">${escapeHtml(item.summary)}</p>
        <div class="science-source">
          <button
            type="button"
            class="science-toggle"
            id="science-toggle-${idx}"
            aria-expanded="false"
            aria-controls="science-details-${idx}"
          >
            <span>${escapeHtml(item.sourceTitle)}</span>
            <span aria-hidden="true">▾</span>
          </button>
          <div class="science-details" id="science-details-${idx}" hidden>
            ${escapeHtml(item.sourceDetails)}
          </div>
        </div>
      </article>`,
      )
      .join('');

    scienceEl.querySelectorAll('.science-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('aria-controls');
        const panel = document.getElementById(targetId);
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!expanded));
        if (panel) panel.hidden = expanded;
      });
    });
  }

  // 6. Этапы работы
  const stepsEl = document.getElementById('steps-list');
  if (stepsEl && Array.isArray(content.steps)) {
    stepsEl.innerHTML = content.steps
      .map(
        (step) => `
      <article class="step-card">
        <span class="step-num">${escapeHtml(step.num)}</span>
        <h3 class="h3">${escapeHtml(step.title)}</h3>
        <p>${escapeHtml(step.text)}</p>
      </article>`,
      )
      .join('');
  }

  // 6б. Интерактивный пример карьерной карты
  initCareerMapPreview(content.careerMapPreview || DEFAULT_PUBLIC_CONTENT.careerMapPreview);

  // 6в. Тарифы
  const tariffsEl = document.getElementById('tariffs-list');
  if (tariffsEl && Array.isArray(content.tariffs)) {
    const visibleTariffs = content.tariffs.filter((t) => t.visible !== false);
    tariffsEl.innerHTML = visibleTariffs
      .map((tariff) => {
        const feats = Array.isArray(tariff.features)
          ? `<ul class="tariff-list">${tariff.features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>`
          : '';
        return `
        <article class="tariff-card ${tariff.featured ? 'tariff-card--featured' : ''}">
          <span class="tariff-badge">${escapeHtml(tariff.badge)}</span>
          <h3 class="h3">${escapeHtml(tariff.title)}</h3>
          <div class="tariff-price">${escapeHtml(tariff.price)}</div>
          <div class="tariff-duration">${escapeHtml(tariff.duration)}</div>
          <p class="tariff-desc">${escapeHtml(tariff.description)}</p>
          ${feats}
          <button
            type="button"
            class="btn ${tariff.featured ? 'btn--primary' : 'btn--secondary'} btn--block"
            id="select-tariff-${escapeHtml(tariff.id)}"
            data-open-modal
            data-source="Тариф: ${escapeHtml(tariff.title)}"
          >
            Выбрать формат
          </button>
        </article>`;
      })
      .join('');
  }

  // 7. Об эксперте
  const expert = content.expert || DEFAULT_PUBLIC_CONTENT.expert;
  setText('expert-eyebrow', expert.eyebrow);
  setText('expert-name', expert.name);
  setText('expert-role', expert.role);
  setText('expert-bio', expert.bio);

  const expertImg = document.getElementById('expert-portrait-img');
  if (expertImg && expert.portraitUrl) {
    expertImg.src = resolveAssetUrl(expert.portraitUrl);
  }

  const principlesEl = document.getElementById('expert-principles');
  if (principlesEl && Array.isArray(expert.principles)) {
    principlesEl.innerHTML = expert.principles.map((p) => `<li>${escapeHtml(p)}</li>`).join('');
  }

  const eduListEl = document.getElementById('expert-education');
  if (eduListEl && Array.isArray(expert.education)) {
    eduListEl.innerHTML = expert.education.map((e) => `<li>${escapeHtml(e)}</li>`).join('');
  }

  const certsEl = document.getElementById('expert-certs');
  if (certsEl && Array.isArray(expert.certificates)) {
    certsEl.innerHTML = expert.certificates
      .map(
        (cert, idx) => `
      <button
        type="button"
        class="cert-thumb"
        id="cert-thumb-${idx}"
        data-cert-src="${escapeHtml(resolveAssetUrl(cert.imageUrl))}"
        data-cert-title="${escapeHtml(cert.title)}"
      >
        <img
          src="${escapeHtml(resolveAssetUrl(cert.imageUrl))}"
          alt="${escapeHtml(cert.title)}"
          width="320"
          height="230"
          loading="lazy"
        />
        <span>${escapeHtml(cert.title)}</span>
      </button>`,
      )
      .join('');

    certsEl.querySelectorAll('.cert-thumb').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (callbacks.onOpenLightbox) {
          callbacks.onOpenLightbox(btn.dataset.certSrc, btn.dataset.certTitle);
        }
      });
    });
  }

  // 8. Кейсы и отзывы (свайп-слайдер)
  initCasesCarousel(content.cases || DEFAULT_PUBLIC_CONTENT.cases);

  // 9. Частые вопросы (FAQ)
  const faqEl = document.getElementById('faq-list');
  if (faqEl && Array.isArray(content.faq)) {
    faqEl.innerHTML = content.faq
      .map(
        (item, idx) => `
      <div class="faq-item">
        <button
          type="button"
          class="faq-trigger"
          id="faq-btn-${idx}"
          aria-expanded="${idx === 0 ? 'true' : 'false'}"
          aria-controls="faq-panel-${idx}"
        >
          <span>${escapeHtml(item.question)}</span>
          <svg class="faq-plus" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
        <div class="faq-panel" id="faq-panel-${idx}" ${idx === 0 ? '' : 'hidden'}>
          ${escapeHtml(item.answer)}
        </div>
      </div>`,
      )
      .join('');

    faqEl.querySelectorAll('.faq-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        const targetId = btn.getAttribute('aria-controls');
        const panel = document.getElementById(targetId);
        btn.setAttribute('aria-expanded', String(!expanded));
        if (panel) panel.hidden = expanded;
      });
    });
  }

  // 11. Контакты в подвале (пустые автоматически скрываются)
  applyFooterContacts(content.contacts || DEFAULT_PUBLIC_CONTENT.contacts);

  // Привязываем кнопки открытия модалки, добавленные динамически (например, тарифы)
  if (callbacks.onRebindModalTriggers) {
    callbacks.onRebindModalTriggers();
  }
}

function applyFooterContacts(contacts) {
  const phoneLink = document.getElementById('footer-phone-link');
  const emailLink = document.getElementById('footer-email-link');
  const tgLink = document.getElementById('footer-tg-link');
  const waLink = document.getElementById('footer-wa-link');
  const igLink = document.getElementById('footer-ig-link');

  if (phoneLink) {
    const phone = String(contacts.phone || '').trim();
    if (phone) {
      phoneLink.textContent = phone;
      phoneLink.href = `tel:${phone.replace(/[^\d+]/g, '')}`;
      phoneLink.hidden = false;
    } else {
      phoneLink.hidden = true;
    }
  }

  if (emailLink) {
    const email = String(contacts.email || '').trim();
    if (email) {
      emailLink.textContent = email;
      emailLink.href = `mailto:${email}`;
      emailLink.hidden = false;
    } else {
      emailLink.hidden = true;
    }
  }

  const toggleSocial = (el, url) => {
    if (!el) return;
    const val = String(url || '').trim();
    if (val) {
      el.href = val.startsWith('http') ? val : `https://${val}`;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  };

  toggleSocial(tgLink, contacts.telegram);
  toggleSocial(waLink, contacts.whatsapp);
  toggleSocial(igLink, contacts.instagram);
}

function initCareerMapPreview(previewData) {
  setText('map-eyebrow', previewData.eyebrow);
  setText('map-title', previewData.title);
  setText('map-subtitle', previewData.subtitle);

  let activeTrack = 'adult';
  let activeTab = 'strengths';

  const trackBtns = document.querySelectorAll('.track-btn');
  const tabBtns = document.querySelectorAll('.map-tab-btn');
  const profileBar = document.getElementById('map-profile-title');
  const panelEl = document.getElementById('map-tab-content');

  const renderMap = () => {
    const track = previewData.tracks?.[activeTrack];
    if (!track || !panelEl) return;

    if (profileBar) {
      profileBar.textContent = track.profileTitle;
    }

    const tabData = track.tabs?.[activeTab];
    if (!tabData) return;

    panelEl.innerHTML = `
      <p class="map-tab-summary">${escapeHtml(tabData.summary)}</p>
      <div class="map-cards-grid">
        ${(tabData.cards || [])
          .map(
            (card) => `
          <div class="map-inner-card">
            <h4>${escapeHtml(card.heading)}</h4>
            <ul>
              ${(card.items || []).map((li) => `<li>${escapeHtml(li)}</li>`).join('')}
            </ul>
          </div>`,
          )
          .join('')}
      </div>
    `;
  };

  trackBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTrack = btn.dataset.track || 'adult';
      trackBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
      renderMap();
    });
  });

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.mapTab || 'strengths';
      tabBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      renderMap();
    });
  });

  renderMap();
}

function initCasesCarousel(cases) {
  const track = document.getElementById('cases-track');
  const dotsWrap = document.getElementById('cases-dots');
  const prevBtn = document.getElementById('cases-prev-btn');
  const nextBtn = document.getElementById('cases-next-btn');
  const viewport = document.getElementById('cases-viewport');
  if (!track || !Array.isArray(cases) || cases.length === 0) return;

  track.innerHTML = cases
    .map(
      (c) => `
    <article class="case-slide">
      <span class="case-segment">${escapeHtml(c.segment)}</span>
      <blockquote class="case-quote">${escapeHtml(c.quote)}</blockquote>
      <div class="case-stages">
        <div class="case-stage">
          <strong>С чем пришли</strong>
          <span>${escapeHtml(c.cameWith)}</span>
        </div>
        <div class="case-stage">
          <strong>Что разобрали</strong>
          <span>${escapeHtml(c.analyzed)}</span>
        </div>
        <div class="case-stage">
          <strong>К чему пришли</strong>
          <span>${escapeHtml(c.result)}</span>
        </div>
      </div>
      <div class="case-client">${escapeHtml(c.client)}</div>
    </article>`,
    )
    .join('');

  let currentIndex = 0;

  const getSlidesPerView = () => (window.innerWidth >= 820 ? 2 : 1);
  const getMaxIndex = () => Math.max(0, cases.length - getSlidesPerView());

  const updateCarousel = () => {
    const maxIdx = getMaxIndex();
    if (currentIndex > maxIdx) currentIndex = maxIdx;
    if (currentIndex < 0) currentIndex = 0;

    const firstSlide = track.querySelector('.case-slide');
    const gap = 22;
    const stepPx = firstSlide ? firstSlide.getBoundingClientRect().width + gap : 0;
    track.style.transform = `translateX(-${currentIndex * stepPx}px)`;

    if (prevBtn) prevBtn.disabled = currentIndex === 0;
    if (nextBtn) nextBtn.disabled = currentIndex >= maxIdx;

    if (dotsWrap) {
      dotsWrap.innerHTML = Array.from({ length: maxIdx + 1 })
        .map(
          (_, idx) => `
        <button
          type="button"
          class="slider-dot ${idx === currentIndex ? 'is-active' : ''}"
          aria-label="Перейти к отзыву ${idx + 1}"
          data-dot-idx="${idx}"
        ></button>`,
        )
        .join('');

      dotsWrap.querySelectorAll('.slider-dot').forEach((dot) => {
        dot.addEventListener('click', () => {
          currentIndex = Number(dot.dataset.dotIdx || 0);
          updateCarousel();
        });
      });
    }
  };

  if (prevBtn) {
    prevBtn.onclick = () => {
      currentIndex -= 1;
      updateCarousel();
    };
  }
  if (nextBtn) {
    nextBtn.onclick = () => {
      currentIndex += 1;
      updateCarousel();
    };
  }

  // Поддержка touch-свайпа на мобильных устройствах
  if (viewport) {
    let startX = 0;
    let deltaX = 0;
    viewport.addEventListener(
      'touchstart',
      (e) => {
        startX = e.touches[0].clientX;
        deltaX = 0;
      },
      { passive: true },
    );
    viewport.addEventListener(
      'touchmove',
      (e) => {
        deltaX = e.touches[0].clientX - startX;
      },
      { passive: true },
    );
    viewport.addEventListener('touchend', () => {
      if (Math.abs(deltaX) > 45) {
        currentIndex += deltaX < 0 ? 1 : -1;
        updateCarousel();
      }
    });
  }

  window.addEventListener('resize', updateCarousel);
  updateCarousel();
}
