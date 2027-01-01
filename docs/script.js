(function () {
  // GitHub Releases remains the source of truth for the current Windows installer.
  const releasePage = 'https://github.com/VeloraTech/GLB-Viewer/releases/latest/download/GLB-Viewer-Setup.exe';
  const platformGuide = 'https://github.com/VeloraTech/GLB-Viewer/blob/main/PLATFORM_SUPPORT.md';
  const releases = {
    windows: releasePage,
    mac: platformGuide,
    linux: platformGuide,
  };

  const labelMap = {
    windows: 'Download for Windows',
    mac: 'View Mac browser support',
    linux: 'View Linux browser support',
    android: 'View desktop downloads',
    ios: 'View desktop downloads',
  };

  // Check mobile user-agent tokens before platform hints: Android browsers may
  // expose a Linux-like platform value through userAgentData.
  function detectOS() {
    const ua = navigator.userAgent || '';
    const uaLower = ua.toLowerCase();

    if (/android/i.test(ua)) return 'android';
    if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
    if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return 'ios';

    const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
    if (platform.includes('windows') || uaLower.includes('windows')) return 'windows';
    if (platform.includes('mac') || uaLower.includes('macintosh')) return 'mac';
    if (platform.includes('linux') || uaLower.includes('linux')) return 'linux';
    return 'unknown';
  }

  function applyOS(osKey) {
    const navCta = document.querySelector('.nav-cta');
    const heroBtn = document.querySelector('.hero-actions .btn-primary');
    const osLabel = document.getElementById('os-detected');
    const downloadBtn = document.getElementById('dl-btn');
    const dlOsSelect = document.getElementById('dl-os');
    const isMobile = osKey === 'android' || osKey === 'ios';
    const isSupported = Object.prototype.hasOwnProperty.call(releases, osKey);
    const label = labelMap[osKey] || 'Choose a desktop download';
    const url = isSupported ? releases[osKey] : '#download';

    if (navCta) {
      navCta.textContent = isMobile ? 'View desktop options' : (osKey === 'windows' ? 'Download for Windows' : label);
      navCta.href = isMobile ? '#download' : url;
    }
    if (heroBtn) {
      heroBtn.textContent = isMobile ? 'View desktop downloads' : (osKey === 'windows' ? 'Download for Windows' : label);
      heroBtn.href = isMobile ? '#download' : url;
    }
    if (downloadBtn) {
      downloadBtn.textContent = isMobile ? 'Choose a desktop platform' : (osKey === 'windows' ? 'Download for Windows' : label);
      downloadBtn.href = isMobile ? '#dl-other' : url;
      if (!downloadBtn.querySelector('span')) downloadBtn.insertAdjacentHTML('beforeend', ' <span aria-hidden="true">↗</span>');
    }
    if (osLabel) {
      osLabel.textContent = isMobile
        ? 'No installation package is currently available for ' + (osKey === 'ios' ? 'iOS' : 'Android') + '. You can still choose a Windows, macOS, or Linux download below.'
        : (osKey === 'unknown'
          ? 'Could not identify your operating system. Choose a desktop download below.'
          : 'Detected OS: ' + osKey.charAt(0).toUpperCase() + osKey.slice(1));
    }
    if (dlOsSelect && isSupported) dlOsSelect.value = osKey;
  }

  const detected = detectOS();
  applyOS(detected);

  // Dropdown handler for "choose another OS"
  const dlCustom = document.getElementById('dl-custom');
  const dlOsSelect = document.getElementById('dl-os');
  if (dlCustom && dlOsSelect) {
    dlCustom.addEventListener('click', () => {
      applyOS(dlOsSelect.value);
    });
  }

  // GoatCounter event adapter. The page-view loader is docs/analytics.js;
  // interaction events are sent only when GoatCounter has loaded. Never send
  // model metadata, filenames, paths, persistent IDs, precise location or fingerprints.
  function track(eventName, props = {}) {
    const safeEvents = new Set(['download_clicked','platform_options_clicked','browser_viewer_opened','animation_preview_changed','roadmap_opened','faq_search','faq_filter','faq_opened','outbound_click']);
    if (!safeEvents.has(eventName) || !window.goatcounter?.count) return;
    const category = props.category ? '/' + String(props.category).toLowerCase().replace(/[^a-z0-9-]/g,'-') : '';
    try { window.goatcounter.count({ path: 'event/' + eventName + category, title: eventName, event: true, no_session: true }); }
    catch (_) { /* Analytics must never affect the viewer. */ }
  }

  document.querySelectorAll('#dl-btn, .nav-cta, .hero-actions .btn-primary').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isDirectDownload = btn.href.includes('/releases/latest/download/');
      track(isDirectDownload ? 'download_clicked' : 'platform_options_clicked', { os: detected });
    });
  });
  document.querySelectorAll('a[href*="/web/"]').forEach(link => link.addEventListener('click', () => track('browser_viewer_opened')));
  document.getElementById('animation-toggle')?.addEventListener('click', () => track('animation_preview_changed'));
  document.querySelectorAll('a[href*="ROADMAP.md"]').forEach(link => link.addEventListener('click', () => track('roadmap_opened')));
  document.querySelectorAll('a[href*="github.com"]').forEach(link => link.addEventListener('click', () => track('outbound_click')));

  const faqSearch = document.getElementById('faq-search');
  const faqItems = [...document.querySelectorAll('.faq-item[data-faq-category]')];
  const faqFilters = [...document.querySelectorAll('[data-faq-filter]')];
  const faqCount = document.getElementById('faq-count');
  const faqEmpty = document.querySelector('.faq-empty');
  let activeFaqCategory = 'featured';
  let faqSearchTracked = false;
  function filterFaq() {
    const query = (faqSearch?.value || '').trim().toLowerCase();
    let visible = 0;
    faqItems.forEach(item => {
      const matchesCategory = activeFaqCategory === 'all' || (activeFaqCategory === 'featured' ? item.dataset.faqFeatured === 'true' : item.dataset.faqCategory === activeFaqCategory);
      const matchesText = !query || item.textContent.toLowerCase().includes(query);
      const show = matchesCategory && matchesText;
      item.hidden = !show;
      if (show) visible++;
    });
    if (faqCount) faqCount.textContent = visible + (visible === 1 ? ' answer' : ' answers');
    if (faqEmpty) faqEmpty.hidden = visible !== 0;
  }
  faqSearch?.addEventListener('input', () => { filterFaq(); if (faqSearch.value.trim() && !faqSearchTracked) { faqSearchTracked = true; track('faq_search'); } });
  faqFilters.forEach(button => button.addEventListener('click', () => {
    activeFaqCategory = button.dataset.faqFilter;
    faqFilters.forEach(item => { const active = item === button; item.classList.toggle('is-active', active); item.setAttribute('aria-pressed', String(active)); });
    filterFaq(); track('faq_filter', { category: activeFaqCategory });
  }));
  faqItems.forEach(item => item.addEventListener('toggle', () => { if (item.open) track('faq_opened', { category: item.dataset.faqCategory }); }));
  filterFaq();

  // Compact mobile navigation with keyboard and touch support.
  const menuButton = document.querySelector('.mobile-menu-btn');
  const primaryNavigation = document.getElementById('primary-navigation');
  if (menuButton && primaryNavigation) {
    const closeMenu = () => {
      menuButton.setAttribute('aria-expanded', 'false');
      menuButton.setAttribute('aria-label', 'Open navigation');
      primaryNavigation.classList.remove('is-open');
    };

    menuButton.addEventListener('click', () => {
      const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
      menuButton.setAttribute('aria-expanded', String(!isOpen));
      menuButton.setAttribute('aria-label', isOpen ? 'Open navigation' : 'Close navigation');
      primaryNavigation.classList.toggle('is-open', !isOpen);
    });

    primaryNavigation.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', closeMenu);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu();
    });

    document.addEventListener('click', (event) => {
      if (!primaryNavigation.contains(event.target) && !menuButton.contains(event.target)) closeMenu();
    });
  }

  // Reveal content as it enters the viewport. Keep all content visible when
  // IntersectionObserver is unavailable or reduced motion is requested.
  const navWrap = document.querySelector('.site-header');
  const revealItems = document.querySelectorAll('[data-reveal]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (navWrap) {
    const updateNav = () => navWrap.classList.toggle('is-scrolled', window.scrollY > 12);
    updateNav();
    window.addEventListener('scroll', updateNav, { passive: true });
  }

  if (!reduceMotion && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('js-motion');
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });

    revealItems.forEach((item, index) => {
      item.style.setProperty('--reveal-delay', (index % 4) * 75 + 'ms');
      revealObserver.observe(item);
    });
  }

  })();
