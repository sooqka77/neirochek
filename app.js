/* UI-контроллер NeiroScan v3 — чистый 1-кнопочный поток без демо-шума */
(function () {
  'use strict';

  const STORAGE_KEY = 'neiroscan_state_v3';
  const QUICK_CHECK_KEYS = [
    { key: 'hasYandexStrong', short: 'Яндекс Карты 4.7+' },
    { key: 'has2gisFull', short: '2ГИС заполнен' },
    { key: 'hasZoonOtzovik', short: 'Есть Zoon / Отзовик' },
    { key: 'reviewsHaveScenarios', short: 'Отзывы со сценариями' },
    { key: 'hasFaqOnSite', short: 'Есть FAQ на сайте' },
    { key: 'hasSchemaLocal', short: 'Schema.org разметка' }
  ];
  const QUICK_KEY_SET = new Set(QUICK_CHECK_KEYS.map(x => x.key));

  const $ = (id) => document.getElementById(id);

  function pluralWord(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function copyText(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(successMsg || 'Скопировано в буфер');
    } catch (_) {
      showToast('Не удалось скопировать — выделите текст вручную');
    }
  }

  function createBlankPoint() {
    return {
      id: 'geo-' + Date.now(),
      isDemo: false,
      name: '',
      aliases: '',
      niche: 'kids',
      city: '',
      district: '',
      address: '',
      usp: '',
      competitor: '',
      siteUrl: '',
      phone: '',
      hours: 'Пн–Вс 10:00–20:00',
      yandexUrl: '',
      gisUrl: '',
      vkUrl: '',
      tgUrl: '',
      readiness: { botsAllowed: true },
      checkedSources: [],
      promptResults: {},
      history: [],
      siteSummary: ''
    };
  }

  function defaultState() {
    return {
      hasRunCheck: false,
      point: createBlankPoint(),
      findingFilter: 'all',
      activeProTab: 'sources',
      showAllPrompts: false
    };
  }

  function loadState() {
    let st = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.point && !parsed.point.isDemo && parsed.point.name) {
          st = Object.assign(st, parsed);
          st.point = Object.assign(createBlankPoint(), parsed.point);
        }
      }
    } catch (_) {}

    if (window.location.hash && window.location.hash.startsWith('#share=')) {
      const payload = NeiroEngine.decodePayload(window.location.hash.slice(7));
      if (payload && payload.name) {
        st.point = Object.assign(createBlankPoint(), payload, { isDemo: false });
        st.hasRunCheck = true;
        history.replaceState(null, '', window.location.pathname + window.location.search);
        setTimeout(() => showToast(`Открыт отчёт по точке «${payload.name}»`), 300);
      }
    }
    return st;
  }

  let state = loadState();
  let customFaq = null;
  let isScanning = false;

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function getPoint() {
    if (!state.point) state.point = createBlankPoint();
    const pt = state.point;
    pt.readiness = pt.readiness || {};
    pt.promptResults = pt.promptResults || {};
    pt.checkedSources = pt.checkedSources || [];
    pt.history = pt.history || [];
    return pt;
  }

  function getBackendUrl() {
    return (window.NEIRO_CONFIG && window.NEIRO_CONFIG.backendUrl)
      ? window.NEIRO_CONFIG.backendUrl.replace(/\/+$/, '')
      : '';
  }

  function trackEvent(event, meta) {
    const api = getBackendUrl();
    if (!api) return;
    try {
      fetch(`${api}/api/telemetry/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'neirochek', event, meta: meta || {} }),
        keepalive: true
      }).catch(() => {});
    } catch (_) {}
  }

  function syncTapChipsVisual() {
    document.querySelectorAll('.tap-chip').forEach(lbl => {
      const cb = lbl.querySelector('input[type="checkbox"]');
      if (cb) lbl.classList.toggle('checked', cb.checked);
    });
  }

  function initStaticControls() {
    $('g-niche').innerHTML = Object.values(NeiroData.NICHES)
      .map(n => `<option value="${esc(n.id)}">${esc(n.label)}</option>`)
      .join('');

    $('quick-readiness-chips').innerHTML = QUICK_CHECK_KEYS.map(item => `
      <label class="tap-chip">
        <input type="checkbox" data-readiness="${esc(item.key)}">
        <span class="dot">✓</span>
        <span>${esc(item.short)}</span>
      </label>
    `).join('');

    $('adv-readiness-checks').innerHTML = NeiroEngine.READINESS_CHECKS
      .filter(chk => !QUICK_KEY_SET.has(chk.key))
      .map(chk => `
        <label class="check-item">
          <input type="checkbox" data-readiness="${esc(chk.key)}">
          <span>${esc(chk.label)}</span>
        </label>
      `).join('');
  }

  function populateFormFromPoint(pt) {
    $('g-name').value = pt.name || '';
    $('g-niche').value = pt.niche || 'kids';
    $('g-district').value = pt.district || pt.city || '';
    $('g-site').value = String(pt.siteUrl || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');
    $('g-usp').value = pt.usp || '';

    $('g-city').value = pt.city || '';
    $('g-address').value = pt.address || '';
    $('g-comp').value = pt.competitor || '';
    $('g-aliases').value = pt.aliases || '';
    $('g-phone').value = pt.phone || '';
    $('g-hours').value = pt.hours || '';
    $('g-yandex').value = pt.yandexUrl || '';
    $('g-gis').value = pt.gisUrl || '';
    $('g-vk').value = pt.vkUrl || '';
    $('g-tg').value = pt.tgUrl || '';

    document.querySelectorAll('[data-readiness]').forEach(cb => {
      cb.checked = !!pt.readiness[cb.getAttribute('data-readiness')];
    });
    syncTapChipsVisual();
  }

  function parseCityFromDistrict(districtText, explicitCity) {
    if (explicitCity) return explicitCity;
    // «метро Чкаловская» — не город: берём только то, что правда город
    return Cities.find(districtText)[0] || '';
  }

  function syncPointFromForm() {
    const pt = getPoint();
    pt.isDemo = false;
    pt.name = $('g-name').value.trim();
    pt.niche = $('g-niche').value || 'kids';
    pt.district = $('g-district').value.trim();
    const explicitCity = $('g-city').value.trim();
    pt.city = parseCityFromDistrict(pt.district, explicitCity);
    const siteVal = $('g-site').value.trim();
    pt.siteUrl = siteVal && /\.[a-zа-яё]{2,}/i.test(siteVal) && !/^https?:\/\//i.test(siteVal) ? 'https://' + siteVal : siteVal;
    pt.usp = $('g-usp').value.trim();
    pt.address = $('g-address').value.trim();
    pt.competitor = $('g-comp').value.trim();
    pt.aliases = $('g-aliases').value.trim();
    pt.phone = $('g-phone').value.trim();
    pt.hours = $('g-hours').value.trim();
    const yVal = $('g-yandex').value.trim();
    pt.yandexUrl = yVal && !/^https?:\/\//i.test(yVal) ? 'https://' + yVal : yVal;
    pt.gisUrl = $('g-gis').value.trim();
    pt.vkUrl = $('g-vk').value.trim();
    pt.tgUrl = $('g-tg').value.trim();

    document.querySelectorAll('[data-readiness]').forEach(cb => {
      pt.readiness[cb.getAttribute('data-readiness')] = cb.checked;
    });
    syncTapChipsVisual();
    customFaq = null;
    saveState();
    return pt;
  }

  function setProgress(visible, pct, statusText, noteText) {
    const box = $('scan-progress');
    box.classList.toggle('hidden', !visible);
    if (!visible) return;
    $('scan-pct').textContent = Math.round(pct) + '%';
    $('scan-fill').style.width = Math.max(4, Math.min(100, pct)) + '%';
    if (statusText) $('scan-status').textContent = statusText;
    if (noteText) $('scan-note').textContent = noteText;
  }

  /* Вид занятий из отметок карточки: «футбол» + «дети» → «секция по футболу для детей» */
  const ACTIVITY_DATIVE = { 'футбол': 'футболу', 'хоккей': 'хоккею', 'плавание': 'плаванию', 'бокс': 'боксу', 'теннис': 'теннису', 'баскетбол': 'баскетболу', 'волейбол': 'волейболу', 'гимнастика': 'гимнастике', 'художественная гимнастика': 'художественной гимнастике', 'танцы': 'танцам', 'шахматы': 'шахматам', 'робототехника': 'робототехнике', 'каратэ': 'каратэ', 'дзюдо': 'дзюдо', 'самбо': 'самбо', 'тхэквондо': 'тхэквондо', 'фигурное катание': 'фигурному катанию', 'английский язык': 'английскому языку', 'программирование': 'программированию', 'рисование': 'рисованию' };
  function activityTermFromCard(m) {
    const at = m && m.attributes;
    if (!at) return '';
    const kind = (at.kinds || []).map(k => String(k).toLowerCase()).find(k => !/групп|индивид|занятия|персональ/.test(k));
    if (!kind) return '';
    const kids = (at.ages || []).some(a => /дет|подрост|малыш/i.test(a));
    const dat = ACTIVITY_DATIVE[kind];
    const base = dat ? `секция по ${dat}` : `занятия «${kind}»`;
    return kids ? `${base} для детей` : base;
  }

  /* Название с сайта: «Uteens — школа программирования» → «Uteens»; иначе домен */
  function nameFromSite(rep, siteUrl) {
    const title = String((rep && rep.title) || '').trim();
    const first = title.split(/\s+[|—–:·-]\s+|\s*\|\s*/)[0].trim();
    if (first && first.length >= 2 && first.length <= 40 && !/^(главная|home|index)$/i.test(first)) return first;
    try { return new URL(siteUrl).hostname.replace(/^www\./, '').split('.')[0].replace(/^./, c => c.toUpperCase()); } catch (_) { return 'Ваш бизнес'; }
  }
  /* Город, про который правда спрашивали нейросеть. Он же — в шапке, вопросах, коде и заказе */
  function askedCity(pt) {
    const pf = pt.profile;
    if (pt.scope === 'russia' || (pf && pf.geoScope === 'russia')) return '';
    // Старые сохранённые проверки: шапка могла говорить «Казань», а вопросы были про Москву — верим вопросам
    if (pf && !pf.cityStatus && Array.isArray(pf.prompts)) return Cities.find(pf.prompts.map(p => p.text).join('. '))[0] || pt.city || '';
    return (pf && pf.city) || pt.city || '';
  }
  const wholeRussia = (pt) => pt.scope === 'russia' || !!(pt.profile && pt.profile.geoScope === 'russia');
  const needsCity = (pt) => !wholeRussia(pt) && (pt.profile && pt.profile.cityStatus ? pt.profile.cityStatus !== 'ok' : !pt.city);

  /* Спрашиваем город: чипы с городами сайта, свой вариант или вся Россия. Возвращает выбор или null, если передумали */
  let closeCityAsk = null;
  function askCity(pt, { change = false } = {}) {
    if (closeCityAsk) closeCityAsk(null);
    const pf = pt.profile || {};
    const opts = (pf.cityOptions || []).slice(0, 6);
    const box = $('city-ask'), input = $('city-ask-input');
    $('city-ask-title').textContent = opts.length > 1 ? 'Какой город проверить?' : 'В каком городе вы работаете?';
    $('city-ask-sub').textContent = [pt.name, pf.what].filter(Boolean).join(' · ')
      + (change ? '' : opts.length > 1 ? '. Городов несколько, а нейросеть в каждом отвечает по-своему.' : '. На сайте города не нашли, а без него ответы будут неточными.');
    $('city-ask-chips').innerHTML = opts.map(c => `<button type="button" class="ca-chip" data-city="${esc(c)}">${esc(c)}</button>`).join('')
      + '<button type="button" class="ca-chip ca-chip-soft" data-scope="russia">Вся Россия, онлайн</button>';
    input.value = '';
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { const f = opts.length ? box.querySelector('.ca-chip') : input; if (f) f.focus({ preventScroll: true }); }, 300);
    return new Promise(resolve => {
      const done = (v) => { closeCityAsk = null; box.classList.add('hidden'); box.onclick = null; $('city-ask-form').onsubmit = null; resolve(v); };
      closeCityAsk = done;
      box.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.scope) done({ scope: 'russia', city: '' });
        else if (b.dataset.city) done({ scope: 'city', city: b.dataset.city });
        else if (b.id === 'city-ask-cancel') done(null);
      };
      $('city-ask-form').onsubmit = (e) => { e.preventDefault(); const c = Cities.canon(input.value); if (c.length >= 2) done({ scope: 'city', city: c }); else input.focus(); };
    });
  }

  /* Город сменили — всё, что относилось к точке в другом городе, забываем */
  function applyCityChoice(pt, choice) {
    pt.city = choice.city; pt.scope = choice.scope;
    ['district', 'address', 'yandexUrl', 'gisUrl', 'phone', 'cardTitle'].forEach(k => { pt[k] = ''; });
    pt.readiness = createBlankPoint().readiness;
    pt.cardMatch = null; pt.cardLoaded = false; pt.yandexStrength = null; pt.unansweredSample = []; pt.napChecked = false;
    pt.profile = null; pt.siteChecklist = null; pt.siteSummary = '';
    populateFormFromPoint(pt);
  }

  /* Нет отметок «вид занятий» — спрашиваем о главной рубрике карточки («компьютерные курсы») */
  function categoryTermFromCard(m, niche) {
    const cats = (m && m.categories) || [];
    const c = cats.find(x => !/^(дополнительное образование|организация|услуги|другое)$/i.test(String(x).trim()));
    if (!c) return '';
    const t = String(c).trim().toLowerCase();
    return niche === 'kids' && !/дет|ребён|подрост/.test(t) ? `${t} для детей` : t;
  }

  const RUN_LABEL = 'Проверить в ИИ <span aria-hidden="true">→</span>';
  async function runAutomatedCheck({ choice = null } = {}) {
    if (isScanning) return;
    if (closeCityAsk) closeCityAsk(null);
    const errEl = $('form-error');
    errEl.classList.add('hidden');
    // Главное поле — сайт; если вставили ссылку на Карты или просто название, тоже поймём
    const rawMain = ($('g-site').value || '').trim();
    let rawYandex = ($('g-yandex').value || '').trim();
    let mainSite = '', mainName = '', mainCity = '';
    if (/yandex\.[a-z]+\/(?:maps|profile)/i.test(rawMain) && !rawYandex) rawYandex = rawMain;
    else if (/^(?:https?:\/\/)?[^\s,]+\.[a-zа-яё]{2,}(?:[\/:?#]\S*)?$/i.test(rawMain)) mainSite = rawMain;
    else if (rawMain) {
      const parts = rawMain.split(',').map(x => x.trim()).filter(Boolean);
      mainName = parts[0] || '';
      mainCity = parts[1] || '';
    }
    let cleanSite = mainSite && !/^https?:\/\//i.test(mainSite) ? 'https://' + mainSite : mainSite;
    let cleanYandex = rawYandex && !/^https?:\/\//i.test(rawYandex) ? 'https://' + rawYandex : rawYandex;

    if (!cleanSite && !cleanYandex && !mainName) {
      errEl.textContent = 'Вставьте адрес сайта — например, vash-site.ru. Нет сайта? Нажмите «Добавить ссылку на Яндекс Карты».';
      errEl.classList.remove('hidden');
      $('g-site').focus();
      return;
    }

    // Сайт поменяли, а ссылка на Карты осталась от прошлой проверки — она про другую точку
    const prev0 = getPoint();
    if (cleanYandex && cleanYandex === prev0.yandexUrl && ((cleanSite && prev0.siteUrl && cleanSite !== prev0.siteUrl) || (mainName && mainName !== prev0.name))) {
      cleanYandex = '';
      $('g-yandex').value = '';
    }
    // Новая точка — начинаем с чистого листа; та же самая (перепроверка из «Уточнить») — сохраняем правки человека
    const prev = getPoint();
    const sameTarget = prev.siteUrl === cleanSite && prev.yandexUrl === cleanYandex && (!mainName || prev.name === mainName);
    if (!sameTarget) {
      state.point = createBlankPoint();
      state.point.niche = '';
      populateFormFromPoint(state.point);
    }
    const pt = sameTarget ? syncPointFromForm() : getPoint();
    pt.isDemo = false;
    pt.siteUrl = cleanSite;
    pt.yandexUrl = cleanYandex;
    if (mainName) pt.name = mainName;
    if (mainCity) { pt.city = Cities.canon(mainCity); pt.scope = 'city'; }
    if (choice) { applyCityChoice(pt, choice); cleanYandex = ''; }
    if (cleanSite) $('g-site').value = cleanSite.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    if (cleanYandex) $('g-yandex').value = cleanYandex;

    isScanning = true;
    const btn = $('btn-run-full-check');
    btn.disabled = true;
    btn.textContent = 'Проверяем…';

    // Сбрасываем прошлые ответы при новом прогоне
    pt.promptResults = {};
    pt.siteSummary = '';
    pt.cardLoaded = false;
    pt.napChecked = false;
    pt.activityTerm = '';
    pt.yandexStrength = null;
    pt.relatedNames = '';
    pt.profile = null;
    pt.siteChecklist = null;
    saveState();

    const api = getBackendUrl();
    const hasGeoOrSite = !!(cleanSite || cleanYandex || pt.name);
    const totalSteps = (hasGeoOrSite ? 1 : 0) + 5;
    let doneSteps = 0;

    setProgress(true, 6, 'Запускаем проверку...', hasGeoOrSite ? 'Сначала проверим карточку Яндекса и сайт, затем зададим 5 вопросов нейросетям.' : 'Задаём 5 реальных покупательских запросов по вашему району.');

    // Шаг 1 (автоматически): параллельный рентген карточки Яндекса + 2ГИС + сайта через /api/geo/lookup
    if (api && hasGeoOrSite) {
      setProgress(true, 10, cleanYandex ? 'Читаем карточку на Яндекс Картах...' : 'Находим вашу точку на Яндекс Картах и проверяем сайт...', cleanYandex || cleanSite || pt.name);
      const lookup = async () => { try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 40000);
        const r = await fetch(`${api}/api/geo/lookup`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            yandexUrl: cleanYandex,
            query: pt.name,
            city: pt.city,
            district: pt.district,
            niche: pt.niche || 'default',
            siteUrl: cleanSite,
            scope: pt.scope || '',
            // Город неясен — сервер не гадает, а возвращает варианты: спросим человека
            askCity: true,
            // Нейросеть читает сайт и карточку: чем занимаетесь, кому продаёте, где — и составляет вопросы клиентов
            profile: true
          })
        });
        clearTimeout(t);
        const data = await r.json();
        const summaryParts = [];
        if (r.ok && data.ok) {
          if (Array.isArray(data.siteChecklist)) pt.siteChecklist = data.siteChecklist;
          if (data.profile && Array.isArray(data.profile.prompts) && data.profile.prompts.length === 5) {
            pt.profile = data.profile;
            const SPHERE_NICHE = { kids: 'kids', bank: 'bank', med: 'med', beauty: 'beauty', sport: 'sport', food: 'food', retail: 'retail', auto: 'auto', services: 'services' };
            if (SPHERE_NICHE[data.profile.sphere]) pt.niche = SPHERE_NICHE[data.profile.sphere];
          }
          if (data.yandexCard && data.yandexCard.ok) {
            const m = data.yandexCard.meta || {};
            const sem = data.yandexCard.semantics || {};
            if (m.title && (!pt.name || data.cardMatch)) pt.name = m.title;
            pt.cardTitle = m.title || '';
            if (!pt.city) pt.city = Cities.find(m.address)[0] || Cities.canon(m.locality);
            if (!pt.district) pt.district = m.metro && m.metro.name ? `метро ${m.metro.name}` : '';
            // Карточку нашёл сервер — адрес берём с неё, а не старый из формы
            if (m.address && (!pt.address || data.cardMatch)) pt.address = m.address;
            if (!pt.niche) pt.niche = NeiroEngine.detectNicheFromText([m.title, ...(m.categories || [])].join(' ')) || 'other';
            pt.cardMatch = data.cardMatch || null;
            // Карточку нашли сами — запоминаем, чтобы она попала и в платный отчёт. Нашли только по названию — не берём: сервер проверит ещё раз
            if (!pt.yandexUrl && m.orgId && data.cardMatch && data.cardMatch.confidence !== 'low') pt.yandexUrl = `https://yandex.ru/maps/org/${m.orgId}/`;
            pt.cardCategories = (m.categories || []).slice(0, 3);
            if (Array.isArray(m.phones) && m.phones[0] && !pt.phone) pt.phone = m.phones[0];
            if (Array.isArray(m.urls) && m.urls[0] && !pt.siteUrl) pt.siteUrl = m.urls[0];
            if (Array.isArray(m.socialLinks)) {
              const tg = m.socialLinks.find(s => /telegram/i.test(s.type || '') && s.href);
              const vk = m.socialLinks.find(s => /vk/i.test(s.type || '') && s.href);
              if (tg && !pt.tgUrl) pt.tgUrl = tg.href;
              if (vk && !pt.vkUrl) pt.vkUrl = vk.href;
            }
            pt.cardLoaded = true;
            pt.activityTerm = activityTermFromCard(m) || categoryTermFromCard(m, pt.niche);
            // Три факта отдельно — движок даст баллы за каждый и подскажет только недостающее
            pt.yandexStrength = { rating: m.rating || 0, reviews: m.reviewCount || 0, prices: (m.priceItems && m.priceItems.count) || 0 };
            if ((m.rating || 0) >= 4.7 && (m.reviewCount || 0) >= 20 && pt.yandexStrength.prices >= 2) pt.readiness.hasYandexStrong = true;
            if ((sem.recent30d || 0) >= 2) pt.readiness.reviewsFresh = true;
            if ((sem.replyRate || 0) >= 70) pt.readiness.ownerRepliesFacts = true;
            if ((sem.strongThemes || []).length >= 2) pt.readiness.reviewsHaveScenarios = true;
            pt.unansweredRecent30d = Number(sem.unansweredRecent30d) || 0;
            pt.unansweredTotal = Number(sem.unansweredTotal) || 0;
            pt.unansweredNegative12m = Number(sem.unansweredNegative12m) || 0;
            pt.unansweredSample = (sem.unansweredReviews || []).slice(0, 4).map(r => ({ author: r.author || '', rating: r.rating, text: String(r.text || '').slice(0, 160) }));
            const unansNote = sem.unansweredRecent30d >= 2 ? ` (${sem.unansweredRecent30d} свежих без ответа)` : '';
            summaryParts.push(`Я.Карты: ${m.rating || '—'} ★ · ${m.reviewCount || 0} отз.${unansNote}`);
          }
          if (data.twogis) {
            pt.readiness.has2gisFull = true;
            if (data.twogis.gisUrl && !pt.gisUrl) pt.gisUrl = data.twogis.gisUrl;
            summaryParts.push(`2ГИС: ${data.twogis.rating || '—'} ★`);
          }
          // Другие названия той же компании: карточки с тем же сайтом и имя в «» из заголовка сайта — это не конкуренты
          pt.relatedNames = [
            ...((data.cardMatch && data.cardMatch.source === 'domain' && data.cardMatch.candidates) || []).map(c => c.title),
            ...((String((data.siteReport && data.siteReport.title) || '').match(/«([^«»]{3,40})»/) || []).slice(1))
          ].filter(Boolean).join(', ');
          if (data.siteReport) {
            const rep = data.siteReport;
            const siteReadable = rep.readable !== false;
            pt.siteUnreadable = !siteReadable;
            pt.siteRobotsUnknown = rep.robots?.allAllowed === null;
            if (rep.robots?.allAllowed !== null && rep.robots?.allAllowed !== undefined) {
              pt.readiness.botsAllowed = !!rep.robots.allAllowed;
            }
            pt.readiness.hasLlmsTxt = !!rep.hasLlmsTxt;
            if (siteReadable) {
              pt.readiness.hasSchemaLocal = !!rep.schema?.hasLocalBusiness;
              pt.readiness.hasFaqOnSite = !!rep.hasFaq;
              pt.readiness.hasLocalPage = !!(rep.https && rep.hasViewport);
              if (rep.links?.yandexUrl && !pt.yandexUrl) pt.yandexUrl = rep.links.yandexUrl;
              if (rep.links?.gisUrl && !pt.gisUrl) { pt.gisUrl = rep.links.gisUrl; pt.readiness.has2gisFull = true; }
              if (rep.links?.vkUrl && !pt.vkUrl) pt.vkUrl = rep.links.vkUrl;
              if (rep.links?.tgUrl && !pt.tgUrl) pt.tgUrl = rep.links.tgUrl;
              if (rep.links?.zoonUrl || rep.links?.otzovikUrl || rep.links?.irecommendUrl) {
                pt.readiness.hasZoonOtzovik = true;
              }
              const h1Note = rep.h1 ? '' : ' · нет главного заголовка';
              summaryParts.push(`Сайт: разметка ${rep.schema?.hasLocalBusiness ? 'есть' : 'не найдена'} · вопросы и ответы ${rep.hasFaq ? 'есть' : 'не найдены'}${h1Note}`);
              // Проверка NAP-конфликта телефонов
              const yPh = String(data.yandexCard?.meta?.phones?.[0] || '').replace(/\D/g, '').slice(-10);
              const sPhList = (rep.phones || []).map(x => String(x).replace(/\D/g, '').slice(-10)).filter(Boolean);
              if (yPh.length === 10 && sPhList.length) pt.napChecked = true;
              if (yPh.length === 10 && sPhList.length && !sPhList.includes(yPh)) {
                pt.readiness.napConsistent = false;
                summaryParts.push(`⚠ Разные телефоны: Я.Карты (${data.yandexCard.meta.phones[0]}) vs сайт (${rep.phones[0]})`);
              } else if (yPh.length === 10 && sPhList.includes(yPh)) {
                pt.readiness.napConsistent = true;
              }
            } else if (rep.wafBlocked) {
              summaryParts.push(`⚠ Сайт закрыт ${rep.wafProvider || 'WAF'} (HTTP ${rep.status || '401/403'}) — проверили Карты и ИИ`);
            } else if (rep.tlsError) {
              summaryParts.push(rep.tls?.isRussianTrustedCa
                ? '⚠ Сертификат Минцифры РФ (зарубежные ИИ падают на TLS) — проверили Карты и ИИ'
                : '⚠ Ошибка SSL на сайте — проверили Карты и ИИ');
            }
            if (siteReadable && rep.tls?.isRussianTrustedCa) {
              summaryParts.push('⚠ Сертификат Минцифры РФ (риск для зарубежных ИИ)');
            }
            if (siteReadable && rep.wafBlockedAuditor) {
              summaryParts.push(`⚠ ${rep.wafProvider || 'WAF'} режет ботов 401/403`);
            }
            if (Number(rep.llmsTxtStatus) >= 500) {
              summaryParts.push(`⚠ /llms.txt → HTTP ${rep.llmsTxtStatus}`);
            }
          }
          if (data.siteReport && !(data.yandexCard && data.yandexCard.ok)) {
            const rep = data.siteReport;
            if (!pt.name) pt.name = nameFromSite(rep, cleanSite);
            if (!pt.niche) pt.niche = NeiroEngine.detectNicheFromText([rep.title, rep.h1, rep.description].join(' ')) || 'other';
          }
          // Город решает сервер один раз — берём его же для вопросов, шапки и заказа
          if (pt.profile && pt.profile.cityStatus) pt.city = wholeRussia(pt) ? '' : pt.profile.city;
          if (summaryParts.length) pt.siteSummary = summaryParts.join(' · ');
        }
      } catch (_) {
        pt.siteSummary = `Не удалось прочитать карточку/сайт автоматически — показали разбор по ответам ИИ.`;
      } };
      await lookup();
      if (needsCity(pt)) {
        // Не угадываем город: оценка не по тому городу хуже, чем один вопрос
        if (!pt.name) pt.name = cleanSite ? nameFromSite(null, cleanSite) : 'Ваш бизнес';
        setProgress(false, 0);
        btn.textContent = 'Выберите город';
        const picked = await askCity(pt);
        if (!picked) {
          isScanning = false; btn.disabled = false; btn.innerHTML = RUN_LABEL;
          $('g-site').focus();
          return;
        }
        applyCityChoice(pt, picked);
        cleanYandex = '';
        saveState();
        btn.textContent = 'Проверяем…';
        setProgress(true, 14, picked.city ? `Ищем вашу точку: ${picked.city}...` : 'Готовим вопросы для всей России...', pt.name);
        await lookup();
        // Сервер не ответил — город всё равно тот, что выбрал человек
        if (!pt.city) pt.city = picked.city;
      }
      doneSteps++;
      setProgress(true, (doneSteps / totalSteps) * 100, 'Карточка и сайт проверены · переходим к нейросетям...', '');
    }

    // Честный индекс: что не проверили автоматически — «Проверьте», а не ноль
    {
      const unk = {};
      if (!pt.cardLoaded) ['hasYandexStrong', 'reviewsFresh', 'ownerRepliesFacts', 'reviewsHaveScenarios'].forEach(k => { if (!pt.readiness[k]) unk[k] = true; });
      if (pt.siteUnreadable) ['hasSchemaLocal', 'hasFaqOnSite', 'hasLocalPage'].forEach(k => { if (!pt.readiness[k]) unk[k] = true; });
      if (pt.siteRobotsUnknown) unk.botsAllowed = true;
      ['has2gisFull', 'hasZoonOtzovik', 'hasNicheCatalogs', 'hasExternalMentions'].forEach(k => { if (!pt.readiness[k]) unk[k] = true; });
      if (!pt.napChecked && !pt.readiness.napConsistent) unk.napConsistent = true;
      pt.readinessUnknown = unk;
    }

    if (!pt.name) pt.name = cleanSite ? nameFromSite(null, cleanSite) : 'Ваш бизнес';
    if (!pt.niche) pt.niche = 'other';
    saveState();
    populateFormFromPoint(pt);
    const prompts = NeiroEngine.buildPromptMatrix(pt).slice(0, 5);
    pt.aiPlannedIds = prompts.map(p => p.id);

    // Шаг 2 (автоматически): 5 живых запросов в ИИ
    let aiErrors = 0;
    const askAi = async (p) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch(`${api}/api/ai/check`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: p.text, businessName: pt.name, searchQuery: p.searchQuery, city: askedCity(pt), scope: wholeRussia(pt) ? 'russia' : (pt.profile ? pt.profile.geoScope : '') })
      });
      clearTimeout(t);
      const data = await r.json();
      if (!r.ok || !data.ok) throw new Error(data.message || data.error || 'server_error');
      const txt = String(data.responseText || '');
      return {
        status: txt.trim() ? 'ok' : 'empty',
        citations: Array.isArray(data.citations) ? data.citations.filter(u => /^https?:\/\//i.test(String(u))).slice(0, 6) : [],
        model: data.model || 'ИИ-сервер',
        checkedAt: new Date().toISOString(),
        responseText: txt,
        quickStatus: ''
      };
    };
    if (api) {
      for (let i = 0; i < prompts.length; i++) {
        setProgress(
          true,
          Math.max(15, (doneSteps / totalSteps) * 100),
          `Спрашиваем нейросеть: вопрос ${i + 1} из ${prompts.length}...`,
          `«${prompts[i].text.slice(0, 95)}...»`
        );
        try {
          pt.promptResults[prompts[i].id] = await askAi(prompts[i]);
        } catch (err) {
          aiErrors++;
          // Ответа нет — это сбой, а не «вас не назвали»: запоминаем, чтобы честно показать «получено N из M»
          pt.promptResults[prompts[i].id] = {
            status: /abort|timeout/i.test(String((err && (err.name + ' ' + err.message)) || '')) ? 'timeout' : 'error',
            model: '', checkedAt: new Date().toISOString(), responseText: '', quickStatus: ''
          };
          if (aiErrors >= 2) break; // Не мучаем пользователя, если сеть недоступна
        }
        doneSteps++;
      }
      // Не ответила на один вопрос — спрашиваем ещё раз, чтобы не показывать «получено 3 из 4»
      const missed = aiErrors === 1 ? prompts.find(p => pt.promptResults[p.id] && pt.promptResults[p.id].status !== 'ok') : null;
      if (missed) {
        setProgress(true, 96, 'Нейросеть не ответила на один вопрос, спрашиваем ещё раз...', `«${missed.text.slice(0, 95)}...»`);
        try { pt.promptResults[missed.id] = await askAi(missed); aiErrors = 0; } catch (_) {}
      }
    }

    state.hasRunCheck = true;
    pt.checkedAt = new Date().toISOString();
    saveState();
    populateFormFromPoint(pt);
    // Полоску прячем до прокрутки: иначе страница сдвигается, и название уезжает под шапку
    setProgress(false, 0);
    renderAll();

    btn.disabled = false;
    btn.innerHTML = RUN_LABEL;
    isScanning = false;

    if (aiErrors >= 2) {
      $('prompts-drawer').open = true;
      showToast('Автопроверка ИИ временно недоступна — открыли 1-клик кнопки Алисы и GigaChat');
    } else {
      $('prompts-drawer').open = true; // один ответ целиком — сразу на виду
      showToast('Проверка завершена!');
    }
    $('results-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function pluralRu(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  // Вас называют в половине ответов и чаще — конкуренты стоят рядом с вами, а не «вместо вас»
  const mostlyNamed = (l) => l.discoveryTested > 0 && l.mentionedCount * 2 >= l.discoveryTested;

  /* Превью полного отчёта: на данных самого бизнеса, первое видно, остальное под замком */
  function renderLockedPreview(pt, audit) {
    const sec = $('locked-section');
    if (!sec) return;
    const l = audit.live || {};
    const lock = '<span class="lk-badge">в полном отчёте</span>';
    const cards = [];
    let hidden = 0;
    const comps = (l.topCompetitors || []).slice(0, 4);
    if (comps.length) {
      hidden += comps.length;
      cards.push(`<div class="lk-card"><div class="lk-head"><h3>Почему нейросети советуют конкурентов</h3>${lock}</div>
        <div class="lk-item lk-open"><b>${esc(comps[0].name)}</b><span>Назван в ${comps[0].hits} ${pluralRu(comps[0].hits, 'ответе', 'ответах', 'ответах')}${mostlyNamed(l) ? '' : ' вместо вас'}. Откуда нейросеть это берёт и что можно сделать вам —</span></div>
        <div class="lk-blur" aria-hidden="true">${comps.map(c => `<div class="lk-item"><b>${esc(c.name)}</b><span>источники, сильные стороны, что перенять</span></div>`).join('')}</div></div>`);
    }
    const unans = pt.unansweredSample || [];
    if (unans.length) {
      const r0 = unans[0];
      const first = String(r0.author || '').trim().split(/\s+/)[0] || 'Клиент';
      const unansN = Number(pt.unansweredTotal) || Number(pt.unansweredRecent30d) || unans.length;
      hidden += Math.max(0, unansN - 1);
      cards.push(`<div class="lk-card"><div class="lk-head"><h3>Ответы на ${unansN} ${pluralWord(unansN, 'отзыв', 'отзыва', 'отзывов')} без ответа${Number(pt.unansweredNegative12m) ? ` · из них ${pt.unansweredNegative12m} ${pluralWord(Number(pt.unansweredNegative12m), 'жалоба', 'жалобы', 'жалоб')}` : ''}</h3>${lock}</div>
        <div class="lk-item lk-open"><b>${esc(first)} · ${esc(String(r0.rating || ''))}★</b><span>«${esc(r0.text.slice(0, 110))}${r0.text.length > 110 ? '…' : ''}»</span><em>↳ ${Number(r0.rating) && Number(r0.rating) <= 3 ? `${esc(first)}, спасибо, что написали прямо. Нам жаль, что так вышло…` : `${esc(first)}, спасибо! Рады, что в «${esc(pt.name || '')}»…`}</em></div>
        <div class="lk-blur" aria-hidden="true">${unans.slice(1).map(r => `<div class="lk-item"><b>${esc(String(r.author || '').split(/\s+/)[0] || 'Клиент')}</b><span>«${esc(r.text.slice(0, 80))}…»</span></div>`).join('') || '<div class="lk-item"><span>…</span></div>'}</div></div>`);
    }
    hidden += 3;
    cards.push(`<div class="lk-card"><div class="lk-head"><h3>Готовый код и тексты для сайта</h3>${lock}</div>
      <div class="lk-item lk-open"><b>Разметка организации</b><span style="font-family:var(--mono);font-size:12px;">{ "@type": "LocalBusiness", "name": "${esc(pt.name || '')}", "address": "${esc(pt.city || '')}"…</span></div>
      <div class="lk-blur" aria-hidden="true"><div class="lk-item"><b>Блок «вопрос — ответ» для сайта</b><span>Сколько стоит, с какого возраста, где находится…</span></div><div class="lk-item"><b>Заголовок и описание страницы</b><span>…</span></div><div class="lk-item"><b>Ссылки на карточки для нейросетей</b><span>…</span></div></div></div>`);
    sec.classList.toggle('hidden', cards.length < 2);
    $('locked-grid').innerHTML = cards.join('');
    $('locked-sub').textContent = `Ещё ${hidden} ${pluralRu(hidden, 'пункт', 'пункта', 'пунктов')} по вашему бизнесу под замком. Первое видно целиком, чтобы было понятно, что внутри.`;
    trackEvent('locked_preview_shown', { cards: cards.length, hidden });
  }

  // Почему площадка отмечена ✓: только то, что видно из ответов и что мы нашли сами
  const PRESENT_LABEL = { site: 'Ваш сайт', card: 'Ваша карточка', url: 'Есть страница про вас', brand_answer: 'Находит вас по названию' };

  /* Мостик к оплате: что именно получит эта точка — из её же результатов. */
  function renderPersonalCta(pt, audit) {
    const ul = $('cta-personal');
    const gen = $('cta-generic');
    if (!ul) return;
    const l = audit.live || {};
    const comps = (l.topCompetitors || []).slice(0, 3).map(c => `«${esc(c.name)}»`);
    const PLATFORM_RE = /(zoon|2gis|yandex|otzovik|irecommend|jsprav|kidsreview|afisha|vk\.|banki|sravni|prodoctorov|napopravku|restoclub|tripadvisor|spr\.ru|orgpage|yell|flamp|dzen|vc\.ru|pikabu|mos\.ru|gosuslugi|avito|profi\.ru|uslugi)/i;
    const doms = ((l.placeToJoin || []).length ? l.placeToJoin : (l.topDomains || []).filter(d => !d.present && PLATFORM_RE.test(d.domain))).slice(0, 3).map(d => esc(d.domain));
    const items = [];
    if (comps.length) items.push(`<b>Почему нейросети советуют ${comps.join(', ')}</b> — и что сделать, чтобы называли вас рядом с ними.`);
    if (doms.length) items.push(`<b>Как попасть туда, откуда ИИ берёт ответы</b>: ${doms.join(', ')}.`);
    const unans = Number(pt.unansweredTotal) || Number(pt.unansweredRecent30d) || 0;
    if (unans >= 2) items.push(`<b>Готовые ответы на ${unans} ${pluralRu(unans, 'отзыв', 'отзыва', 'отзывов')} без ответа</b> — остаётся проверить и вставить.`);
    items.push('<b>Готовый код и тексты для сайта</b>: разметка Schema.org, блок вопросов и ответов, заголовки — вставить за 15 минут.');
    const ready = comps.length || doms.length || unans >= 2;
    ul.innerHTML = items.slice(0, 5).map(s => `<li>${s}</li>`).join('');
    ul.classList.toggle('hidden', !ready);
    if (gen) gen.classList.toggle('hidden', !!ready);
    const h = ul.closest('section') && ul.closest('section').querySelector('h3');
    if (h) h.textContent = ready ? `Что будет в полном отчёте по «${pt.name || 'вашему бизнесу'}»` : 'Что дальше: разобрать 1 канал или забрать всё под ключ';
  }

  function renderFindingsList(items) {
    if (!items.length) return '<p class="hint">В этой категории пунктов нет.</p>';
    return items.map(f => {
      const tag = f.level === 'red' ? 'Критично' : f.level === 'yellow' ? 'Улучшить' : f.level === 'unknown' ? 'Проверьте' : 'Готово';
      if (f.level === 'unknown') {
        const needsCard = ['hasYandexStrong', 'reviewsFresh', 'ownerRepliesFacts', 'reviewsHaveScenarios'].includes(f.key);
        return `
        <div class="unk-row">
          <div class="unk-q"><b>${esc(f.title)}</b><span>${esc(f.fix)}</span></div>
          <div class="unk-actions">${needsCard
            ? '<button type="button" class="btn btn-outline btn-xs" data-unk-card="1">Добавить ссылку ↑</button>'
            : `<button type="button" class="btn btn-outline btn-xs" data-unk-key="${esc(f.key)}" data-unk-answer="yes">Да</button><button type="button" class="btn btn-outline btn-xs" data-unk-key="${esc(f.key)}" data-unk-answer="no">Нет</button>`}</div>
        </div>`;
      }
      return `
        <div class="finding ${f.level}">
          <span class="f-tag ${f.level}">${tag}</span>
          <div>
            <h4>${esc(f.title)}</h4>
            <div class="f-fix"><b>Что сделать:</b> ${esc(f.fix)}</div>
            ${f.why ? `<details class="f-more"><summary>Почему это важно</summary><p class="f-why">${esc(f.why)}</p></details>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  /* Паспорт ответа: какая нейросеть отвечала, когда и на какие сайты из поиска опиралась */
  function answerPassport(saved) {
    if (!saved || !saved.responseText || !String(saved.responseText).trim()) return '';
    const when = saved.checkedAt ? new Date(saved.checkedAt) : null;
    const whenTxt = when && !isNaN(when) ? when.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
    const links = (saved.citations || []).filter(u => /^https?:\/\//i.test(String(u))).slice(0, 4).map(u => {
      let host = '';
      try { host = new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; }
      return `<a href="${esc(u)}" target="_blank" rel="noopener nofollow">${esc(host)}</a>`;
    }).filter(Boolean);
    return `<p class="answer-passport">Отвечала: ${esc(saved.model || 'нейросеть')}${whenTxt ? ` · ${esc(whenTxt)}` : ''}${links.length ? ` · опиралась на: ${links.join(', ')}` : ''}</p>`;
  }

  function renderPrompts(pt, audit) {
    const visiblePrompts = state.showAllPrompts ? audit.prompts : audit.prompts.slice(0, 5);
    const models = ['Алиса / Яндекс AI', 'GigaChat', 'ChatGPT Search', 'Perplexity', 'DeepSeek'];

    // Бесплатно — один ответ целиком (лучше тот, где вас не назвали: видно, кого советуют), остальные — в 250 ₽
    const withText = visiblePrompts.filter(p => pt.promptResults[p.id] && String(pt.promptResults[p.id].responseText || '').trim());
    const sample = withText.find(p => p.id !== 'p4' && audit.live.perPromptAnalysis[p.id] && !audit.live.perPromptAnalysis[p.id].mentioned) || withText[0];
    const sampleId = sample ? sample.id : '';

    const html = visiblePrompts.map((p, idx) => {
      const saved = pt.promptResults[p.id] || { model: models[0], responseText: '', quickStatus: '' };
      const an = audit.live.perPromptAnalysis[p.id];
      const isBrand = p.id === 'p4';
      let cardCls = '';
      let badgeHtml = `<span class="res-badge idle">Не проверено</span>`;
      const failed = audit.live.failed && audit.live.failed[p.id];
      if (!an && failed) {
        badgeHtml = `<span class="res-badge idle">${failed === 'timeout' ? 'Нет ответа · не дождались' : 'Нет ответа · сбой'}</span>`;
      }

      if (an) {
        if (an.hallucinationFlags.length) {
          cardCls = 'warn';
          badgeHtml = `<span class="res-badge warn">⚠ Проверьте ответ</span>`;
        } else if (an.isDirectBrandCheck && !an.mentioned) {
          cardCls = 'miss';
          badgeHtml = `<span class="res-badge bad">✕ Не знает вас по названию</span>`;
        } else if (an.isDirectBrandCheck) {
          cardCls = an.sentiment === 'negative' ? 'miss' : 'hit';
          badgeHtml = an.sentiment === 'negative'
            ? `<span class="res-badge bad">Есть негатив</span>`
            : `<span class="res-badge good">✓ ИИ знает бренд</span>`;
        } else if (an.mentioned) {
          cardCls = 'hit';
          badgeHtml = `<span class="res-badge good">✓ Назвала вас${an.position ? ` · ${an.position}-е место` : ''}</span>`;
        } else {
          cardCls = 'miss';
          badgeHtml = `<span class="res-badge bad">${an.citedOnly ? '✕ Читала ваш сайт, но не назвала' : '✕ Нет в ответе'}</span>`;
        }
      }

      const qs = saved.quickStatus || '';
      const quickButtonsHtml = isBrand ? `
        <div class="quick-verdict-row">
          <span class="hint">Отметить вручную:</span>
          <button type="button" class="qv-btn ${qs === 'brand_ok' ? 'active-good' : ''}" data-qv="${esc(p.id)}" data-val="brand_ok">✓ Знает хорошо</button>
          <button type="button" class="qv-btn ${qs === 'brand_vacuum' ? 'active-warn' : ''}" data-qv="${esc(p.id)}" data-val="brand_vacuum">~ Мало данных</button>
          <button type="button" class="qv-btn ${qs === 'brand_bad' ? 'active-bad' : ''}" data-qv="${esc(p.id)}" data-val="brand_bad">⚠ Ошибка / негатив</button>
        </div>
      ` : `
        <div class="quick-verdict-row">
          <span class="hint">Отметить вручную:</span>
          <button type="button" class="qv-btn ${qs === 'top3' ? 'active-good' : ''}" data-qv="${esc(p.id)}" data-val="top3">✓ В топ-3</button>
          <button type="button" class="qv-btn ${qs === 'low' ? 'active-warn' : ''}" data-qv="${esc(p.id)}" data-val="low">~ В конце</button>
          <button type="button" class="qv-btn ${qs === 'miss' ? 'active-bad' : ''}" data-qv="${esc(p.id)}" data-val="miss">✕ Нас нет</button>
        </div>
      `;

      const hasText = !!(saved.responseText && saved.responseText.trim());
      // Закрытые ответы не выводим вовсе — ни текстом, ни в поле ввода
      const answerBlock = hasText && p.id !== sampleId
        ? `<p class="locked-note">Ответ целиком — в «Разборе 1 канала · Нейросети» за 250 ₽</p>`
        : `<details class="paste-toggle" ${hasText ? 'open' : ''}>
            <summary>${hasText ? 'Текст ответа ИИ (нажмите, чтобы скрыть)' : '+ Вставить ответ из Алисы / ChatGPT вручную'}</summary>
            <div style="margin-top:8px;">
              <div class="field">
                <textarea rows="3" data-resp-for="${esc(p.id)}" placeholder="Вставьте ответ нейросети...">${esc(saved.responseText || '')}</textarea>
              </div>
            </div>
          </details>`;
      return `
        <div class="prompt-card ${cardCls}" data-pid="${esc(p.id)}">
          <div class="prompt-top">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="intent-tag">#${idx + 1}${p.intent && p.intent !== p.title ? ` · ${esc(p.intent)}` : ''}</span>
              <strong style="font-size:14.5px;">${esc(p.title)}</strong>
            </div>
            ${badgeHtml}
          </div>
          <div class="prompt-q">${esc(p.text)}</div>
          ${answerPassport(saved)}
          <p class="hint ai-self">Спросить самому в другой нейросети:</p>
          <div class="ai-btn-row">
            <button type="button" class="ai-chip ru-main" data-launch-url="${esc(p.links.yandexAi)}" data-copy-q="${esc(p.text)}">Яндекс AI (Алиса) ↗</button>
            <button type="button" class="ai-chip ru-giga" data-launch-url="${esc(p.links.gigachat)}" data-copy-q="${esc(p.text)}">GigaChat ↗</button>
            <button type="button" class="ai-chip" data-launch-url="${esc(p.links.chatgpt)}" data-copy-q="${esc(p.text)}">ChatGPT ↗</button>
            <button type="button" class="ai-chip" data-launch-url="${esc(p.links.perplexity)}" data-copy-q="${esc(p.text)}">Perplexity ↗</button>
            <button type="button" class="ai-chip" data-copy-only="${esc(p.text)}">Копировать</button>
          </div>
          ${quickButtonsHtml}
          ${answerBlock}
        </div>
      `;
    }).join('');

    $('prompts-list').innerHTML = html;

    $('prompts-list').querySelectorAll('[data-launch-url]').forEach(btn => {
      btn.addEventListener('click', () => {
        copyText(btn.getAttribute('data-copy-q'), 'Запрос скопирован — открываем нейросеть!');
        window.open(btn.getAttribute('data-launch-url'), '_blank', 'noopener');
      });
    });
    $('prompts-list').querySelectorAll('[data-copy-only]').forEach(btn => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-only'), 'Запрос скопирован!'));
    });
    $('prompts-list').querySelectorAll('[data-qv]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-qv');
        const val = btn.getAttribute('data-val');
        const prev = pt.promptResults[pid] || { model: models[0], responseText: '', quickStatus: '' };
        pt.promptResults[pid] = {
          model: prev.model,
          responseText: prev.responseText,
          quickStatus: prev.quickStatus === val ? '' : val
        };
        saveState();
        renderAll();
      });
    });
    $('prompts-list').querySelectorAll('[data-resp-for]').forEach(ta => {
      ta.addEventListener('input', () => {
        const pid = ta.getAttribute('data-resp-for');
        const prev = pt.promptResults[pid] || { model: models[0], responseText: '', quickStatus: '' };
        pt.promptResults[pid] = { model: prev.model, responseText: ta.value, quickStatus: prev.quickStatus };
        saveState();
        renderDashboardOnly();
      });
    });
  }

  function renderProArtifacts(pt, audit) {
    const checked = new Set(pt.checkedSources || []);
    $('sources-checklist').innerHTML = audit.niche.sources.map(src => {
      const done = checked.has(src.name);
      const pCls = src.priority === 'Критично' ? 'crit' : src.priority === 'Важно' ? 'imp' : 'opt';
      return `
        <div class="src-item ${done ? 'done' : ''}">
          <label class="src-left" style="cursor:pointer;">
            <input type="checkbox" data-src-name="${esc(src.name)}" ${done ? 'checked' : ''}>
            <div>
              <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                <strong style="font-size:14.5px;">${esc(src.name)}</strong>
                <span class="prio-tag ${pCls}">${esc(src.priority)}</span>
              </div>
              <p class="hint" style="margin-top:3px;">${esc(src.why)}</p>
            </div>
          </label>
          <a class="btn btn-outline btn-xs" href="${esc(src.url)}" target="_blank" rel="noopener">Открыть ↗</a>
        </div>
      `;
    }).join('');

    $('sources-checklist').querySelectorAll('[data-src-name]').forEach(cb => {
      cb.addEventListener('change', () => {
        const name = cb.getAttribute('data-src-name');
        const set = new Set(pt.checkedSources || []);
        if (cb.checked) set.add(name);
        else set.delete(name);
        pt.checkedSources = Array.from(set);
        saveState();
        renderDashboardOnly();
      });
    });

    $('schema-code').textContent = NeiroEngine.generateSchemaJsonLd(pt);
    $('llms-code').textContent = NeiroEngine.generateLlmsTxt(pt);
    $('robots-code').textContent = NeiroEngine.generateRobotsSnippet();

    if (!customFaq) customFaq = NeiroEngine.generateFaqItems(pt);
    $('faq-editor').innerHTML = customFaq.map((it, i) => `
      <div style="border:1px solid var(--line);border-radius:10px;padding:11px;margin-bottom:8px;background:#FAFAF8;">
        <div class="field" style="margin-bottom:6px;">
          <label>Вопрос ${i + 1}</label>
          <input type="text" data-faq-q="${i}" value="${esc(it.q)}">
        </div>
        <div class="field">
          <label>Прямой ответ</label>
          <textarea rows="2" data-faq-a="${i}">${esc(it.a)}</textarea>
        </div>
      </div>
    `).join('');
    $('faq-code').textContent = NeiroEngine.buildFaqCode(customFaq);

    $('faq-editor').querySelectorAll('[data-faq-q]').forEach(inp => {
      inp.addEventListener('input', () => {
        customFaq[Number(inp.getAttribute('data-faq-q'))].q = inp.value;
        $('faq-code').textContent = NeiroEngine.buildFaqCode(customFaq);
      });
    });
    $('faq-editor').querySelectorAll('[data-faq-a]').forEach(ta => {
      ta.addEventListener('input', () => {
        customFaq[Number(ta.getAttribute('data-faq-a'))].a = ta.value;
        $('faq-code').textContent = NeiroEngine.buildFaqCode(customFaq);
      });
    });

    $('semantics-list').innerHTML = audit.niche.semanticAnchors
      .map((a, idx) => `<div class="anchor-chip"><b>${idx + 1}.</b> ${esc(a)}</div>`)
      .join('');

    renderHistoryChart(pt);
  }

  function renderHistoryChart(pt) {
    const hist = pt.history || [];
    const wrap = $('history-chart-wrap');
    if (!hist.length) {
      wrap.innerHTML = `<p class="hint" style="padding:12px;background:#FAFAF8;border-radius:10px;border:1px solid var(--line);">Пока нет сохранённых замеров. Нажмите «Сохранить замер», чтобы отслеживать рост видимости.</p>`;
      return;
    }
    const W = 440, H = 155, padL = 34, padR = 16, padT = 18, padB = 28;
    const innerW = W - padL - padR, innerH = H - padT - padB;
    const step = hist.length > 1 ? innerW / (hist.length - 1) : 0;
    const ptX = (i) => hist.length === 1 ? padL + innerW / 2 : padL + i * step;
    const ptY = (val) => padT + innerH * (1 - Math.max(0, Math.min(100, val)) / 100);
    const lineMent = hist.map((h, i) => `${ptX(i).toFixed(1)},${ptY(h.mentionRate).toFixed(1)}`).join(' ');

    wrap.innerHTML = `
      <svg class="history-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Динамика видимости в ИИ">
        <line x1="${padL}" y1="${ptY(0)}" x2="${W - padR}" y2="${ptY(0)}" stroke="#CBD5E1" stroke-width="1"/>
        <line x1="${padL}" y1="${ptY(50)}" x2="${W - padR}" y2="${ptY(50)}" stroke="#E2E8F0" stroke-dasharray="3 3"/>
        <line x1="${padL}" y1="${ptY(100)}" x2="${W - padR}" y2="${ptY(100)}" stroke="#E2E8F0" stroke-dasharray="3 3"/>
        ${hist.length > 1 ? `<polyline fill="none" stroke="#1D4ED8" stroke-width="2.5" points="${lineMent}"/>` : ''}
        ${hist.map((h, i) => `<circle cx="${ptX(i)}" cy="${ptY(h.mentionRate)}" r="5" fill="#1D4ED8"/><text x="${ptX(i)}" y="${H - 8}" text-anchor="middle" font-size="10.5" fill="#475569" font-family="monospace">${esc(h.date)}</text>`).join('')}
      </svg>
    `;
  }

  function renderDashboardOnly() {
    const ws = $('results-workspace');
    ws.classList.toggle('hidden', !state.hasRunCheck);
    if (!state.hasRunCheck) return;

    const pt = getPoint();
    const safePt = Object.assign({}, pt, { name: pt.name || 'Ваш бизнес', city: askedCity(pt) });
    const audit = NeiroEngine.runGeoAudit(safePt);

    $('res-title').textContent = safePt.name;
    const addrEl = $('res-addr');
    if (addrEl) {
      const addr = String(safePt.address || safePt.district || '').replace(/^Москва,\s*/, '');
      const when = pt.checkedAt ? new Date(pt.checkedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : '';
      const asked = wholeRussia(pt) ? 'вся Россия' : safePt.city || 'город не указан';
      const cm = pt.cardMatch;
      const how = !cm ? '' : cm.source === 'site_link' ? 'Точку нашли по ссылке на вашем сайте.'
        : cm.source === 'domain' ? (cm.confidence === 'high' ? 'Точку нашли в Яндекс Картах по адресу сайта.' : `По адресу сайта в Картах ${cm.candidates.length} ${pluralRu(cm.candidates.length, 'точка', 'точки', 'точек')} — проверили ту, где больше всего отзывов.`)
        : 'Точку нашли в Картах по названию — проверьте, что это вы.';
      addrEl.innerHTML = `<span class="res-meta"><b>${esc(asked)}</b> <button type="button" class="link-btn" data-change-city>Другой город</button>${when ? ` · проверка ${esc(when)}` : ''} · ${esc(audit.status.who || 'нейросеть Яндекса с поиском')}</span>`
        + (addr ? `<span class="found-note">${esc(addr)}</span>` : '') + (how ? ` <span class="found-note">${esc(how)} <button type="button" class="link-btn" data-wrong-point>Не та точка?</button></span>` : '');
    }
    $('res-score').textContent = audit.totalScore;
    const stBadge = $('res-status');
    stBadge.textContent = audit.status.label;
    stBadge.className = 'status-badge ' + audit.status.code;
    $('res-summary').textContent = audit.status.summary;

    const arc = $('gauge-arc');
    arc.style.strokeDashoffset = (314.16 * (1 - audit.totalScore / 100)).toFixed(1);
    arc.style.stroke = audit.status.code === 'good' ? '#15803D' : audit.status.code === 'mid' ? '#D97706' : '#B91C1C';

    const l = audit.live;
    const brandText = l.brandCheckStatus === 'vacuum' ? 'Мало данных'
      : l.brandCheckStatus === 'positive' ? 'Знает, хвалит'
      : l.brandCheckStatus === 'negative' ? 'Есть негатив'
      : l.brandCheckStatus === 'neutral' ? 'Знает'
      : l.brandCheckStatus === 'absent' ? 'Не знает'
      : '—';

    $('res-kpis').innerHTML = `
      <div class="kpi-box accent"><span class="k">Видимость в ИИ</span><span class="v">${l.mentionRate !== null ? l.mentionRate + '%' : '—'}</span><span class="kpi-note">${l.discoveryTested ? `назвали в ${l.mentionedCount} из ${l.discoveryTested} ${l.discoveryTested === 1 ? 'ответа' : 'ответов'} этой проверки` : (l.discoveryFailed ? 'нейросеть не ответила' : 'ещё не проверяли')}${l.discoveryTested && l.discoveryPlanned > l.discoveryTested ? ` · получено ${l.discoveryTested} из ${l.discoveryPlanned}` : ''}</span></div>
      <div class="kpi-box"><span class="k">В топ-3 ИИ</span><span class="v">${l.top3Rate !== null ? l.top3Rate + '%' : '—'}</span></div>
      <div class="kpi-box"><span class="k">Готовность к ИИ</span><span class="v">${audit.readinessScore}/100</span><span class="kpi-note">сайт и карточка</span></div>
      <div class="kpi-box"><span class="k">По вашему названию</span><span class="v" style="font-size:15px;padding-top:4px;">${brandText}</span></div>
    `;

    $('res-pillars').innerHTML = audit.pillars.map(pl => {
      if (pl.max <= 0) {
        return `
        <div class="pillar-row">
          <span>${esc(pl.label)}</span>
          <span class="mono pl-none">не проверено</span>
        </div>`;
      }
      const pct = Math.round((pl.score / pl.max) * 100);
      const cls = pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'bad';
      return `
        <div class="pillar-row">
          <span>${esc(pl.label)}</span>
          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div>
          <span class="mono" style="text-align:right;font-weight:700;">${pl.score}/${pl.max}</span>
        </div>
      `;
    }).join('');

    const sb = $('site-audit-banner');
    if (pt.siteSummary) {
      // Зелёным — только когда всё в порядке: «не найдено» с галочкой читалось как похвала
      const trouble = /не найден|нет главного|⚠|без ответа|Не удалось/i.test(pt.siteSummary);
      sb.textContent = (trouble ? 'Что увидели: ' : '✓ ') + pt.siteSummary;
      sb.classList.toggle('is-warn', trouble);
      sb.classList.remove('hidden');
    } else {
      sb.classList.add('hidden');
    }

    $('hallucination-slot').innerHTML = l.hallucinations.length
      ? `<div class="alert-box"><b>Обнаружены риски в ответах ИИ:</b><ul style="margin:6px 0 0;padding-left:18px;">${l.hallucinations.map(h => `<li><b>${esc(h.promptTitle)}:</b> ${esc(h.flag)}</li>`).join('')}</ul></div>`
      : '';

    // Как сервис понял бизнес — чтобы было видно, почему вопросы именно такие
    const pl = $('profile-line');
    if (pl) {
      const pf = pt.profile;
      const where = !pf ? '' : pf.geoScope === 'russia' ? 'вся Россия' : pf.geoScope === 'district' && pf.district ? `${pf.city || ''}, ${pf.district}` : (pf.city || '');
      pl.innerHTML = pf && pf.source === 'llm'
        ? `<b>Как мы поняли ваш бизнес:</b> ${esc(pf.what || '')}${pf.audienceText ? ` · клиенты: ${esc(pf.audienceText)}` : ''}${where ? ` · ${esc(where)}` : ''}. Вопросы составлены так, как их задают ваши клиенты.`
        : '';
      pl.classList.toggle('hidden', !(pf && pf.source === 'llm'));
    }
    const platOf = {};
    (l.competitorPlatforms || []).forEach(c => { platOf[String(c.name).toLowerCase()] = c.domains || []; });
    const compTitle = $('comp-title');
    if (compTitle) compTitle.textContent = mostlyNamed(l) ? 'Кого нейросеть называет рядом с вами' : 'Кого нейросеть советует вместо вас';
    $('comp-rank-list').innerHTML = l.topCompetitors.length
      ? l.topCompetitors.map((c, i) => {
          const pl = (platOf[String(c.name).toLowerCase()] || []).slice(0, 3);
          return `<div class="rank-row"><span><b>#${i + 1}</b> ${esc(c.name)}${pl.length ? `<br><span class="hint">источники ответа: ${pl.map(esc).join(', ')}</span>` : ''}</span><span class="mono" style="font-weight:700;">${c.hits} ${pluralRu(c.hits, 'ответ', 'ответа', 'ответов')}</span></div>`;
        }).join('')
      : `<p class="hint" style="margin-top:8px;">Конкуренты в ответах ИИ пока не определены — откройте блок «5 ответов ИИ» ниже, чтобы посмотреть полные тексты.</p>`;

    $('domain-rank-list').innerHTML = l.topDomains.length
      ? l.topDomains.map(d => `
          <div class="rank-row">
            <div><span class="mono" style="font-weight:700;">${esc(d.domain)}</span> <span class="hint">(${d.hits})</span></div>
            <span class="gap-pill ${d.present ? 'ok' : 'none'}">${d.present ? '✓ ' + (PRESENT_LABEL[d.how] || 'Связала с вами') : 'Нет ссылки на вас'}</span>
          </div>
        `).join('') + ((l.placeToJoin || []).length
          ? `<div class="alert-box" style="margin-top:10px;"><b>Разместитесь там же, где конкуренты:</b> ${l.placeToJoin.map(p => esc(p.domain)).join(', ')}. Нейросеть ссылалась на эти площадки, когда советовала конкурентов, а вас с ними не связала.</div>`
          : '')
      : `<p class="hint" style="margin-top:8px;">Источники цитирования появятся после проверки ответов ИИ.</p>`;

    // Чек-лист сайта: статус каждого пункта и что не так; «как исправить» — в отчёте
    const scCard = $('site-checklist-card');
    if (scCard) {
      const list = Array.isArray(pt.siteChecklist) ? pt.siteChecklist : [];
      const CLS = { bad: ['miss', 'Исправить'], check: ['none', 'Проверить'], ok: ['ok', '✓ В порядке'] };
      $('site-checklist-list').innerHTML = list.map(x => `
          <div class="rank-row" style="align-items:flex-start;">
            <div><b>${esc(x.title)}</b>${x.status !== 'ok' ? `<br><span class="hint">${esc(x.text)}</span>` : ''}</div>
            <span class="gap-pill ${CLS[x.status] ? CLS[x.status][0] : 'none'}" style="white-space:nowrap;">${CLS[x.status] ? CLS[x.status][1] : ''}</span>
          </div>`).join('');
      scCard.classList.toggle('hidden', !list.length);
    }

    renderPersonalCta(pt, audit);
    renderLockedPreview(pt, audit);
    const topIssues = audit.findings.filter(f => f.level === 'red' || f.level === 'yellow').slice(0, 3);
    const unknowns = audit.findings.filter(f => f.level === 'unknown');
    const cardUnknown = unknowns.filter(f => audit.cardKeys.includes(f.key));
    const otherUnknown = unknowns.filter(f => !audit.cardKeys.includes(f.key));
    const cardAsk = cardUnknown.length ? `
        <div class="unk-row">
          <div class="unk-q"><b>Карточка на Яндекс Картах и отзывы не проверены</b><span>Алиса берёт факты о местном бизнесе прежде всего из Карт. Добавьте ссылку — проверим рейтинг, свежие отзывы и ответы.</span></div>
          <div class="unk-actions"><button type="button" class="btn btn-outline btn-xs" data-unk-card="1">Добавить ссылку ↑</button></div>
        </div>` : '';
    // Ошибок в баллах нет — показываем, что осталось доделать на сайте, а не «поддерживайте в актуальном состоянии»
    const siteTodo = (Array.isArray(pt.siteChecklist) ? pt.siteChecklist : []).filter(x => x.status === 'bad' || x.status === 'check')
      .sort((a, b) => (a.status === 'bad' ? 0 : 1) - (b.status === 'bad' ? 0 : 1)).slice(0, 3)
      .map(x => ({ level: 'yellow', title: x.title, fix: x.text, why: '' }));
    $('top-findings').innerHTML = topIssues.length ? renderFindingsList(topIssues)
      : `<p class="hint" style="margin-bottom:10px;">Серьёзных ошибок не нашли.${siteTodo.length ? ' Вот что ещё можно доделать.' : ''}</p>${siteTodo.length ? renderFindingsList(siteTodo) : ''}`;
    const unkSec = $('unk-section');
    if (unkSec) {
      unkSec.classList.toggle('hidden', !unknowns.length);
      $('unk-list').innerHTML = cardAsk + (otherUnknown.length ? renderFindingsList(otherUnknown) : '');
    }
    $('all-findings-label').textContent = `Показать все ${audit.findings.length} пунктов: исправить ${audit.counts.red + audit.counts.yellow}${audit.counts.unknown ? `, проверить ${audit.counts.unknown}` : ''}`;

    const listed = audit.findings.filter(f => f.level !== 'unknown');
    const filtered = state.findingFilter === 'all'
      ? listed
      : listed.filter(f => f.level === state.findingFilter);
    $('res-findings').innerHTML = renderFindingsList(filtered);

    renderProArtifacts(safePt, audit);
  }

  function renderAll() {
    // После проверки пример результата под формой больше не нужен — сразу настоящий
    const hx = document.getElementById('hx');
    if (hx) hx.classList.toggle('hx-has-result', !!state.hasRunCheck);
    renderDashboardOnly();
    if (state.hasRunCheck) {
      const pt = getPoint();
      const safePt = Object.assign({}, pt, { name: pt.name || 'Ваш бизнес', city: askedCity(pt) });
      const audit = NeiroEngine.runGeoAudit(safePt);
      renderPrompts(pt, audit);
    }
  }

  function bindEvents() {
    $('geo-form').addEventListener('submit', (e) => {
      e.preventDefault();
      runAutomatedCheck();
    });

    // «Другой город» в шапке результата: выбрали — проверяем заново уже по нему
    document.addEventListener('click', async (e) => {
      if (!(e.target.closest && e.target.closest('[data-change-city]')) || isScanning) return;
      const choice = await askCity(getPoint(), { change: true });
      if (choice) runAutomatedCheck({ choice });
    });

    // Синхронизация полей уточнения внутри tune-drawer
    // Ответы «Да / Нет» на то, что не проверили автоматически
    document.addEventListener('click', (e) => {
      const cardBtn = e.target.closest && (e.target.closest('[data-unk-card]') || e.target.closest('[data-wrong-point]'));
      if (cardBtn) {
        const det = document.querySelector('#g-yandex') && document.querySelector('#g-yandex').closest('details');
        if (det) det.open = true;
        const inp = $('g-yandex');
        if (inp) { inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => inp.focus(), 350); }
        return;
      }
      const b = e.target.closest && e.target.closest('[data-unk-key]');
      if (!b) return;
      const key = b.getAttribute('data-unk-key');
      const pt = getPoint();
      pt.readiness[key] = b.getAttribute('data-unk-answer') === 'yes';
      if (pt.readinessUnknown) delete pt.readinessUnknown[key];
      const cb = document.querySelector(`[data-readiness="${key}"]`);
      if (cb) cb.checked = pt.readiness[key];
      saveState();
      renderDashboardOnly();
      trackEvent('unknown_answer', { field: key, answer: b.getAttribute('data-unk-answer') });
      showToast('Учли — индекс пересчитан');
    });
    $('tune-drawer').addEventListener('input', () => { syncPointFromForm(); renderDashboardOnly(); });
    $('tune-drawer').addEventListener('change', (e) => {
      const key = e.target && e.target.getAttribute && e.target.getAttribute('data-readiness');
      const pt0 = getPoint();
      if (key && pt0.readinessUnknown) delete pt0.readinessUnknown[key];
      syncPointFromForm(); renderDashboardOnly();
    });

    $('btn-new-check').addEventListener('click', () => {
      state.point = createBlankPoint();
      state.hasRunCheck = false;
      customFaq = null;
      saveState();
      populateFormFromPoint(state.point);
      renderAll();
      $('g-site').value = '';
      $('g-yandex').value = '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => $('g-site').focus(), 350);
    });

    $('btn-rerun-ai').addEventListener('click', () => runAutomatedCheck());
    $('btn-rerun-tune').addEventListener('click', () => { window.scrollTo({ top: 0, behavior: 'smooth' }); runAutomatedCheck(); });

    $('findings-filters').querySelectorAll('[data-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.findingFilter = btn.getAttribute('data-filter');
        $('findings-filters').querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderDashboardOnly();
      });
    });

    $('pro-tabs').querySelectorAll('[data-pro-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-pro-tab');
        state.activeProTab = tab;
        $('pro-tabs').querySelectorAll('[data-pro-tab]').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.pro-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'pro-pane-' + tab));
      });
    });

    $('btn-copy-schema').addEventListener('click', () => copyText($('schema-code').textContent, 'Schema.org JSON-LD скопирован!'));
    $('btn-copy-llms').addEventListener('click', () => copyText($('llms-code').textContent, 'Текст llms.txt скопирован!'));
    $('btn-copy-robots').addEventListener('click', () => copyText($('robots-code').textContent, 'Блок robots.txt скопирован!'));
    $('btn-copy-faq').addEventListener('click', () => copyText($('faq-code').textContent, 'HTML + FAQPage JSON-LD скопирован!'));

    $('btn-download-llms').addEventListener('click', () => {
      const blob = new Blob([$('llms-code').textContent], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'llms.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      showToast('Файл llms.txt скачан');
    });

    $('btn-export-csv').addEventListener('click', () => {
      const pt = getPoint();
      const audit = NeiroEngine.runGeoAudit(Object.assign({}, pt, { name: pt.name || 'Точка' }));
      const csv = NeiroEngine.exportMatrixCsv(pt, audit);
      const lines = csv.split(/\r?\n/).filter(Boolean);
      if (lines.length <= 1) {
        showToast('Сначала выполните проверку — и матрица выгрузится в CSV');
        return;
      }
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const slug = (pt.name || 'llm-matrix').toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').slice(0, 32);
      a.download = `neiroscan-matrix-${slug}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      trackEvent('export_csv', { rows: lines.length - 1 });
      showToast(`Матрица LLM (${lines.length - 1} строк) скачана`);
    });

    $('btn-save-snapshot').addEventListener('click', () => {
      const pt = getPoint();
      const audit = NeiroEngine.runGeoAudit(Object.assign({}, pt, { name: pt.name || 'Точка' }));
      const now = new Date();
      const d = String(now.getDate()).padStart(2, '0') + '.' + String(now.getMonth() + 1).padStart(2, '0');
      pt.history.push({ date: d, mentionRate: audit.live.mentionRate !== null ? audit.live.mentionRate : 0, readiness: audit.readinessScore });
      if (pt.history.length > 12) pt.history = pt.history.slice(-12);
      saveState();
      renderHistoryChart(pt);
      showToast(`Замер за ${d} сохранён`);
    });

    $('btn-clear-history').addEventListener('click', () => {
      getPoint().history = [];
      saveState();
      renderHistoryChart(getPoint());
      showToast('История очищена');
    });

    $('btn-share-report').addEventListener('click', () => {
      const pt = Object.assign({}, getPoint());
      delete pt.id;
      const base = window.location.origin + window.location.pathname;
      copyText(`${base}#share=${NeiroEngine.encodePayload(pt)}`, 'Ссылка на отчёт скопирована!');
    });
    $('btn-print-report').addEventListener('click', () => window.print());

    function planToTariff(plan) {
      const planLow = String(plan || '').toLowerCase();
      return planLow.includes('ии-сайт') ? 'ai_site'
        : planLow.includes('250') ? 'recs_250'
        : planLow.includes('3 карточ') ? 'pack_3'
        : planLow.includes('10 карточ') ? 'pack_10'
        : planLow.includes('vip') || planLow.includes('5 000') ? 'vip_5000'
        : 'pro_950';
    }
    function payLinkFor(tariffId) {
      const links = (window.NEIRO_CONFIG && window.NEIRO_CONFIG.payLinks) || {};
      return links[tariffId] || '';
    }

    // Принимает ли сервер оплату онлайн (ключи ЮKassa в geo-api). Без них — режим заявки.
    let payOnline = false;
    (function probePayments() {
      const api = getBackendUrl();
      if (!api) return;
      fetch(`${api}/health`).then(r => r.json()).then(h => { payOnline = !!(h && h.payments && h.payments.yookassa); }).catch(() => {});
    })();

    // Что покупают: название, цена и что внутри — показываем в окне оплаты
    const TARIFF_INFO = {
      recs_250: { title: 'Разбор 1 канала · Нейросети', price: 250, online: true, desc: 'Все 5 ответов нейросети Яндекса целиком и с источниками, ошибки сайта, план 7 шагов и 5 вопросов маркетологу.' },
      pro_950: { title: 'Всё под ключ · Карты + нейросети', price: 950, online: true, desc: 'Оба разбора (Карты + Яндекс + ChatGPT), разбор до 50 отзывов и конкурентов + все готовые материалы: ответы на 15 отзывов, картинка с QR-кодом, прайс, «вопросы и ответы» и код для сайта, план на 14 дней. Вставить готовое на сайт и в карточку вам нужно самим.' },
      pack_3: { title: 'Пакет на 3 точки', price: 2490, online: false, desc: '3 полных отчёта «Карты + ИИ» и сравнение филиалов.' },
      pack_10: { title: 'Пакет на 10 точек', price: 6900, online: false, desc: 'Рейтинг всех филиалов и единый план работ.' },
      vip_5000: { title: 'Пилот для сети', price: 0, online: false, desc: 'Каждый месяц замеряем все ваши точки в Картах и нейросетях и присылаем задачи команде. Расскажите о сети, предложим, с чего начать.' },
      ai_site: { title: 'ИИ-сайт: создание и размещение', price: 5500, online: true, monthly: 2500, desc: 'Сайт, который нейросети легко читают: текст без скриптов, разметка, цены таблицей, ответы на вопросы клиентов. Размещаем у себя, добавляем в Яндекс и Bing, обновляем каждый месяц.' }
    };

    // Order / pricing modal
    const ordBack = $('order-backdrop');
    let selectedPlan = '';
    let ordInitialPoint = '';
    let ordOpener = null;
    const closeOrder = () => {
      if (ordBack.classList.contains('hidden')) return;
      ordBack.classList.add('hidden');
      if (ordOpener && ordOpener.focus) ordOpener.focus({ preventScroll: true });
    };
    document.querySelectorAll('[data-order-plan]').forEach(btn => {
      btn.addEventListener('click', () => {
        ordOpener = btn;
        selectedPlan = btn.getAttribute('data-order-plan') || '';
        const pt = getPoint();
        const tid = planToTariff(selectedPlan);
        const info = TARIFF_INFO[tid];
        const online = !!info && info.online;
        const lead = !online;
        $('order-eyebrow').textContent = tid === 'ai_site' ? 'Заказ сайта' : online ? 'Оплата отчёта' : 'Заявка';
        const ptLbl = document.querySelector('label[for="ord-point"]');
        if (ptLbl) ptLbl.textContent = tid === 'ai_site' ? 'Ваш сайт сейчас или название компании' : lead ? 'Компания: название или сайт' : 'Ваша точка — сайт, ссылка на Яндекс Карты или название';
        $('order-title').textContent = info ? info.title : selectedPlan;
        $('order-plan-label').textContent = info ? info.desc : '';
        $('order-price').innerHTML = info && info.price ? `${info.price.toLocaleString('ru-RU')} ₽ <span>${info.monthly ? `создание и первый месяц · дальше ${info.monthly.toLocaleString('ru-RU')} ₽ в месяц` : online ? 'разово, без подписки · 1 точка' : ''}</span>` : '';
        ordInitialPoint = [pt.name, lead ? '' : askedCity(pt), pt.yandexUrl || pt.siteUrl].filter(Boolean).join(' · ');
        $('ord-point').value = ordInitialPoint;
        const ordLbl = document.querySelector('label[for="ord-contact"]');
        if (ordLbl) ordLbl.textContent = tid === 'ai_site' ? 'Почта — для чека и связи по сайту' : lead ? 'Куда ответить: почта или Telegram' : 'Почта — для чека и ссылки на отчёт';
        const contactEl = $('ord-contact');
        contactEl.type = lead ? 'text' : 'email';
        contactEl.placeholder = lead ? 'name@mail.ru или @имя' : 'name@mail.ru';
        $('ord-lead').classList.toggle('hidden', !lead);
        $('ord-branches').required = lead;
        $('ord-branches-label').textContent = tid === 'vip_5000' ? 'Сколько филиалов и в каких городах' : 'Какие точки проверить: ссылки или названия с городом';
        $('ord-branches').placeholder = tid === 'vip_5000' ? 'Например: 12, Москва и Казань' : 'Через запятую, можно начать с одной';
        // Полный отчёт без карточки — без половины про Карты. Говорим до оплаты, а не после
        const noCard = tid === 'pro_950' && state.hasRunCheck && !pt.cardLoaded && !pt.yandexUrl;
        $('ord-card').classList.toggle('hidden', !noCard);
        $('ord-yandex').value = '';
        $('order-consent').innerHTML = lead
          ? 'Нажимая «Оставить заявку», вы соглашаетесь с <a href="privacy.html" target="_blank">политикой обработки данных</a>.'
          : 'Нажимая «Оплатить», вы принимаете <a href="oferta.html" target="_blank">оферту</a> и <a href="privacy.html" target="_blank">политику обработки данных</a>.';
        $('order-status').textContent = tid === 'ai_site' ? 'После оплаты напишем вам на почту в течение рабочего дня и начнём делать сайт.' : online ? 'Отчёт соберётся сам и откроется после оплаты, обычно за 1–2 минуты.' : 'Сейчас платить не нужно. Ответим в течение рабочего дня.';
        const subBtn = $('order-submit');
        subBtn.disabled = false;
        subBtn.textContent = online ? `Оплатить ${info.price.toLocaleString('ru-RU')} ₽` : 'Оставить заявку';
        ordBack.classList.remove('hidden');
        setTimeout(() => (($('ord-point').value && !lead) ? contactEl : $('ord-point').value ? $('ord-branches') : $('ord-point')).focus(), 60);
        trackEvent('order_open', { plan: selectedPlan });
      });
    });
    $('btn-close-order').addEventListener('click', closeOrder);
    ordBack.addEventListener('click', (e) => { if (e.target === ordBack) closeOrder(); });
    // С клавиатуры: Esc закрывает, Tab не уходит за пределы окна
    document.addEventListener('keydown', (e) => {
      if (ordBack.classList.contains('hidden')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeOrder(); return; }
      if (e.key !== 'Tab') return;
      const f = [...ordBack.querySelectorAll('button, input, textarea, a[href]')].filter(x => !x.disabled && x.offsetParent);
      const first = f[0], last = f[f.length - 1];
      if (!ordBack.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    // Ссылка из отчёта «Заказать ИИ-сайт» (?plan=ai-site) сразу открывает окно оплаты
    if (new URLSearchParams(location.search).get('plan') === 'ai-site') {
      const aiBtn = document.querySelector('[data-order-plan^="ИИ-сайт"]');
      if (aiBtn) setTimeout(() => aiBtn.click(), 400);
    }
    $('order-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pointName = ($('ord-point').value || '').trim();
      const contact = ($('ord-contact').value || '').trim();
      const pt = getPoint();
      const tariffId = planToTariff(selectedPlan);
      const info = TARIFF_INFO[tariffId];
      const online = !!(info && info.online);
      const api = getBackendUrl();
      const stEl = $('order-status');
      const subBtn = $('order-submit');
      if (subBtn.disabled) return;
      if (!pointName) {
        stEl.textContent = 'Укажите сайт, ссылку на Яндекс Карты или название точки с городом.';
        $('ord-point').focus();
        return;
      }
      if (!online && !/^[^\s@]+@[^\s@]+\.[^\s@]+$|^@[a-z0-9_]{4,32}$|t\.me\/\+?[a-z0-9_-]{4,}/i.test(contact) && contact.replace(/\D/g, '').length < 10) {
        stEl.textContent = 'Проверьте почту или Telegram: иначе мы не сможем ответить.';
        $('ord-contact').focus();
        return;
      }
      const userEdited = Boolean(pointName && pointName !== ordInitialPoint);
      const yMatch = pointName.match(/https?:\/\/[^\s]*yandex\.[a-z]+\/[^\s,]+/i);
      const urlMatch = pointName.match(/https?:\/\/(?![^\s]*yandex\.)[^\s,]+/i);
      const bareDom = !yMatch && !urlMatch ? pointName.match(/(?:^|[\s,(])([a-zа-яё0-9][a-zа-яё0-9.-]*\.(?:ru|рф|com|org|net|io|pro|su|moscow))(?:\/[^\s,]*)?/i) : null;
      const parsedYandex = yMatch ? yMatch[0] : '';
      const parsedSite = urlMatch ? urlMatch[0] : (bareDom ? 'https://' + bareDom[1] : '');
      const cardUrl = ($('ord-yandex').value || '').trim().replace(/^(?!https?:\/\/)(?=\S)/i, 'https://');
      const payloadInput = userEdited
        ? {
            name: (parsedYandex || parsedSite) ? '' : pointName,
            // Человек вписал город в строку — отчёт будет про него
            city: Cities.find(pointName.replace(/https?:\/\/\S+/g, ' '))[0] || '',
            scope: '',
            district: '',
            niche: 'other',
            usp: '',
            yandexUrl: parsedYandex,
            gisUrl: '',
            siteUrl: parsedSite,
            phone: ''
          }
        : {
            name: pt.name || ((parsedYandex || parsedSite) ? '' : pointName),
            city: askedCity(pt),
            scope: wholeRussia(pt) ? 'russia' : askedCity(pt) ? 'city' : '',
            district: pt.district || '',
            niche: pt.niche || 'other',
            usp: pt.usp || '',
            yandexUrl: pt.yandexUrl || parsedYandex,
            gisUrl: pt.gisUrl || '',
            siteUrl: pt.siteUrl || parsedSite,
            phone: pt.phone || ''
          };

      if (cardUrl && /yandex\./i.test(cardUrl)) payloadInput.yandexUrl = cardUrl;

      const restoreBtn = () => {
        subBtn.disabled = false;
        subBtn.textContent = online ? `Оплатить ${info.price.toLocaleString('ru-RU')} ₽` : 'Оставить заявку';
      };
      subBtn.disabled = true;
      subBtn.textContent = online ? 'Переходим к оплате...' : 'Отправляем...';
      stEl.textContent = online ? 'Создаём платёж в ЮKassa...' : 'Сохраняем заявку...';
      if (api) {
        try {
          const r = await fetch(`${api}/api/orders/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              app: 'neiroscan',
              tariffId,
              contact,
              email: contact,
              ...(online ? {} : { lead: { branches: $('ord-branches').value.trim(), comment: $('ord-comment').value.trim() } }),
              input: payloadInput
            })
          });
          const d = await r.json();
          if (!r.ok || !d.ok) {
            restoreBtn();
            stEl.textContent = (d && d.message) || 'Не получилось создать заказ. Проверьте почту или напишите нам: hello@checkgeo.ru.';
            trackEvent('order_failed', { status: r.status, error: d && d.error });
            return;
          }
          if (r.ok && d.ok && d.mode === 'payment' && d.paymentUrl) {
            stEl.textContent = 'Переходим на страницу оплаты ЮKassa...';
            window.location.href = d.paymentUrl;
            return;
          }
          if (r.ok && d.ok && d.mode === 'preorder') {
            restoreBtn();
            stEl.textContent = online
              ? 'Заказ сохранён, но платёжный шлюз временно не ответил — попробуйте ещё раз через минуту или напишите на hello@checkgeo.ru.'
              : `✓ Заявка у нас. Ответим в течение рабочего дня: ${contact}.`;
            if (!online) { subBtn.disabled = true; subBtn.textContent = 'Заявка отправлена'; $('ord-comment').value = ''; }
            return;
          }
        } catch (_) {
          restoreBtn();
          stEl.textContent = 'Не удалось связаться с сервером — проверьте интернет и нажмите ещё раз.';
          trackEvent('order_network_error', { tariffId });
          return;
        }
      }
      const payLink = payLinkFor(tariffId);
      if (payLink) {
        trackEvent('pay_redirect', { plan: selectedPlan, tariffId });
        stEl.textContent = 'Открываем страницу оплаты...';
        setTimeout(() => { window.location.href = payLink; }, 400);
        return;
      }
      restoreBtn();
      const txt = `Заявка NeiroScan (${selectedPlan}): ${pointName} | Контакт: ${contact}`;
      copyText(txt, 'Заявка отправлена и скопирована!');
      stEl.textContent = '✓ Заявка принята! Напишем на указанную почту.';
      setTimeout(() => ordBack.classList.add('hidden'), 1800);
    });

    trackEvent('page_view');
  }

  initStaticControls();
  populateFormFromPoint(getPoint());
  bindEvents();
  renderAll();
})();
