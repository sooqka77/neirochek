/* Площадки, на которые ссылается нейросеть, и есть ли там вы — только то, что видно из ответов.
 *
 * Раньше «Вы есть / Вас не нашли» ставилось по галочкам анкеты: для banki.ru и 2ГИС почти всегда «не нашли»,
 * даже если бизнес там есть. Теперь «есть» — только по фактам:
 *  - нейросеть в ответе про вас сослалась на эту площадку (ответ про бренд, где вас узнали);
 *  - ссылка-источник ведёт на страницу с вашим названием или доменом в адресе (banki.ru/…/modulbank);
 *  - это ваш сайт, или ваша карточка на Яндекс Картах / в 2ГИС, которую мы сами нашли.
 * Иначе — «нет ссылки на вас», а не «вас там нет»: этого мы не знаем.
 *
 * Один и тот же файл лежит в geo-api/src и в neirochek/ (как brand-match.js): правьте здесь и копируйте туда.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./brand-match'));
  else root.NeiroSources = factory(root.BrandMatch);
})(typeof self !== 'undefined' ? self : this, function (BrandMatch) {
'use strict';

/* Площадки-справочники, отзовики, сравнялки и медиа: туда можно «разместиться». Пополняется по прогонам (research/) */
const PLATFORM_RE = /(^|\.)(zoon|2gis|yandex|otzovik|irecommend|jsprav|kidsreview|afisha|vk|banki|sravni|prodoctorov|napopravku|restoclub|tripadvisor|spr|orgpage|yell|flamp|dzen|vc|pikabu|mos|avito|profi|uslugi|rbc|kp|vbr|bankiros|finuslugi|frankrg|cian|domclick|kinopoisk|tutu|otzyvy|pravda-sotrudnikov|dreamjob|hh|startpack|ucheba|tutortop|kursfinder|edutoria|sports|fitness|gorodrabot|tomesto|restoran|zoon|ru\.trip|ozon|wildberries|market|reviews|otziv|docdoc|doctu|1000bankov|klerk|fitnesstop|fitmost|restaurantguru|novostroy-m|m2|nbki|tproger|allcourses|kursfinder)\./i;

function hostOf(u) {
  try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; }
}
/* Сводим поддомены к площадке: moscow.kiber-one.com → kiber-one.com, но yandex.ru/maps считаем Яндексом */
function rootOf(host) {
  const h = String(host || '').toLowerCase();
  const parts = h.split('.');
  if (parts.length <= 2) return h;
  const sld = parts.slice(-2).join('.');
  return /^(com|net|org|msk|spb)\.ru$/.test(sld) ? parts.slice(-3).join('.') : sld;
}

/* Справочники, где у компании своя страница-карточка. Только им верим «нашла вас по названию»:
 * поиск по названию на справочнике почти всегда приводит на вашу карточку. Медиа и сервисы (tutu, dzen) — нет */
const DIRECTORY_RE = /(^|\.)(2gis|zoon|yandex|otzovik|irecommend|jsprav|kidsreview|prodoctorov|napopravku|docdoc|banki|sravni|vbr|bankiros|restoclub|tripadvisor|restaurantguru|flamp|yell|spr|orgpage|rusprofile|list-org|checko|vk|t)\./i;

/* Домен — собственный сайт конкурента (tochka.com для «Точка»): туда «разместиться» нельзя */
function isOwnSiteOf(domain, name) {
  const label = String(domain || '').split('.')[0];
  if (!label || label.length < 3) return false;
  const b = BrandMatch.build({ name: String(name || ''), aliases: '', site: '' });
  if (BrandMatch.mentions(label, b)) return true;
  const sk = BrandMatch.skeleton(label);
  return (b.skeletons || []).some(x => x.length >= 4 && (sk.startsWith(x) || x.startsWith(sk)));
}

function urlMentionsBrand(url, brand) {
  if (!brand) return false;
  let path = '';
  try {
    const x = new URL(url);
    // Адрес страницы и поддомен: banki.ru/banks/bank/modulbank, uteens.clients.site, inginirium-butovo.ru
    const sub = x.hostname.toLowerCase().replace(/^www\./, '').split('.').slice(0, -1).join(' ');
    path = decodeURIComponent(x.pathname + ' ' + x.search).toLowerCase() + ' ' + sub;
  } catch (_) { return false; }
  const label = brand.domain || '';
  if (label && label.length >= 4 && path.includes(label)) return true;
  // modulbank, rocketbank: слово бренда латиницей в адресе страницы
  for (const sk of brand.skeletons || []) {
    for (const part of path.split(/[^a-z0-9]+/)) {
      if (part.length >= 4 && BrandMatch.skeleton(part).startsWith(sk) && BrandMatch.skeleton(part).length <= sk.length + 3) return true;
    }
  }
  return false;
}

/**
 * checks: [{ contour, status, citations: [url], responseText, analysis: { mentioned, domains, competitors } }]
 * ctx: { siteUrl, yandexUrl, gisUrl, name, aliases }
 * → { domains: [{ domain, hits, present, how }], competitorPlatforms: [{ name, domains }] }
 */
function analyzeSources(checks, ctx = {}) {
  const brand = BrandMatch.build({ name: ctx.name || '', aliases: ctx.aliases || '', site: ctx.siteUrl || '' });
  const siteRoot = rootOf(hostOf(ctx.siteUrl || ''));
  const map = new Map();
  const add = (domain, patch = {}) => {
    if (!domain) return;
    const cur = map.get(domain) || { domain, hits: 0, present: false, how: '' };
    cur.hits += patch.hit ? 1 : 0;
    if (patch.present && !cur.present) { cur.present = true; cur.how = patch.how; }
    map.set(domain, cur);
  };
  const ok = (checks || []).filter(c => c && (!c.status || c.status === 'ok'));
  for (const c of ok) {
    const urls = (c.citations || []).filter(u => /^https?:\/\//i.test(String(u)));
    const doms = new Set([...urls.map(u => rootOf(hostOf(u))), ...((c.analysis && c.analysis.domains) || []).map(d => rootOf(hostOf(d)))].filter(Boolean));
    for (const d of doms) add(d, { hit: true });
    for (const u of urls) {
      const d = rootOf(hostOf(u));
      if (siteRoot && d === siteRoot) add(d, { present: true, how: 'site' });
      else if (urlMentionsBrand(u, brand)) add(d, { present: true, how: 'url' });
    }
    // Ответ про вас, где вас узнали: справочники-источники этого ответа знают вас (страница-карточка по вашему названию)
    if (c.contour === 'Брендовый' && c.analysis && c.analysis.mentioned) {
      for (const d of doms) if (DIRECTORY_RE.test(d)) add(d, { present: true, how: 'brand_answer' });
    }
  }
  if (siteRoot && map.has(siteRoot)) add(siteRoot, { present: true, how: 'site' });
  if (ctx.yandexUrl && map.has('yandex.ru')) add('yandex.ru', { present: true, how: 'card' });
  if (ctx.gisUrl && map.has('2gis.ru')) add('2gis.ru', { present: true, how: 'card' });

  // Где нейросеть нашла конкурентов: площадки-источники ответов, в которых их назвали
  const comp = new Map();
  for (const c of ok) {
    if (c.contour === 'Брендовый') continue;
    const doms = [...new Set([...(c.citations || []).map(u => rootOf(hostOf(u))), ...((c.analysis && c.analysis.domains) || []).map(d => rootOf(hostOf(d)))].filter(Boolean))];
    for (const name of (c.analysis && c.analysis.competitors) || []) {
      const k = String(name).toLowerCase();
      const cur = comp.get(k) || { name, hits: 0, domains: new Map() };
      cur.hits++;
      for (const d of doms) if (d !== siteRoot) cur.domains.set(d, (cur.domains.get(d) || 0) + 1);
      comp.set(k, cur);
    }
  }
  const competitorPlatforms = [...comp.values()].sort((a, b) => b.hits - a.hits).slice(0, 6).map(c => ({
    name: c.name, hits: c.hits,
    domains: [...c.domains.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d).slice(0, 5)
  }));

  const domains = [...map.values()].sort((a, b) => b.hits - a.hits || Number(b.present) - Number(a.present));
  // Площадки, где нейросеть видит конкурентов, но не связала с ними вас — «разместитесь там же»
  const yours = new Set(domains.filter(d => d.present).map(d => d.domain));
  const counts = new Map();
  for (const c of competitorPlatforms) for (const d of c.domains) counts.set(d, (counts.get(d) || 0) + 1);
  const compNames = competitorPlatforms.map(c => c.name);
  for (const c of competitorPlatforms) c.domains = c.domains.filter(d => !compNames.some(n => isOwnSiteOf(d, n))).slice(0, 4);
  const placeToJoin = [...counts.entries()]
    .filter(([d]) => !yours.has(d) && PLATFORM_RE.test(d) && !/^(google|wikipedia)\./.test(d) && !compNames.some(n => isOwnSiteOf(d, n)))
    .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([domain, competitors]) => ({ domain, competitors }));
  return { domains, competitorPlatforms, placeToJoin };
}

return { analyzeSources, rootOf, hostOf, urlMentionsBrand, isOwnSiteOf, PLATFORM_RE };
});
