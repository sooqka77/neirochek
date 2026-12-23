/* Узнавание бренда в тексте ответа нейросети. Один и тот же файл лежит в geo-api/src и в neirochek/ —
 * правьте здесь и копируйте туда (тест в geo-api/test/run.js сверяет копии, если обе на месте).
 *
 * Что считаем упоминанием:
 *  1) полное название («Инжинириум МГТУ им. Баумана») или синоним владельца;
 *  2) часть в кавычках («Квант» из «Школа робототехники «Квант»»);
 *  3) отличительное слово без родовых («Пиксель» из «Школа программирования Пиксель»), с падежами;
 *  4) имя из домена сайта (inginirium из inginirium.ru — в том числе в ссылке inginirium-butovo.ru);
 *  5) то же слово другой азбукой: Uteens ↔ Ютинс, Inginirium ↔ Инжинириум.
 * Родовые слова («школа», «салон», «клиника», «МГТУ», «имени») сами по себе упоминанием не считаются. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BrandMatch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Слова, которые есть в названиях у многих бизнесов ниши — по ним бренд не узнать
  const GENERIC = new Set(('школа школы школу школе студия студии клуб клуба центр центра центре салон салона клиника клиники ' +
    'магазин магазина одежды обуви банк банка отделение офис филиал кафе ресторан кофейня бар пиццерия пекарня ' +
    'детский детская детское детские детей дети детям ребенка спортивный спортивная спортивного спортивные ' +
    'мгту мгу имени им ооо ип ао пао зао нко ано и на для по в с у от до при ' +
    'кружок кружки секция секции академия академии сеть сети дом мир город лаборатория мастерская ' +
    'программирования робототехники творчества футбола тенниса плавания танцев английского языка языков ' +
    'красоты фитнес фитнеса стоматология стоматологии медицинский медцентр автосервис барбершоп ателье ' +
    'доктор плюс про лайф групп group school club center studio shop store cafe kids fitness beauty pro plus academy ' +
    'развития образования образовательный учебный курсы курс').split(/\s+/));

  // Прилагательные вида занятий («Футбольная школа», «Танцевальная студия») — не название
  const GENERIC_STEM = /^(футбол|хоккей|баскетбол|волейбол|теннис|шахмат|танцев|музыкал|художеств|творческ|языков|компьютерн|медицинск|стоматологич|косметолог|юридическ|бухгалтерск|ремонтн|автомобил|образовател|учебн|спортивн|развивающ|частн|семейн|городск|детск)/;

  // Родовое слово в начале названия («Клиника Доктор Плюс») — его отбрасываем, когда ищем название фразой
  const CATEGORY = new Set(('школа студия клуб центр салон клиника магазин кафе ресторан кофейня бар пиццерия пекарня банк ' +
    'кружок секция академия сеть ателье автосервис барбершоп стоматология медцентр мастерская лаборатория дом').split(' '));

  const CYR = { 'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'g', 'з': 'z', 'и': 'i', 'й': 'i',
    'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h',
    'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sh', 'ъ': '', 'ы': 'i', 'ь': '', 'э': 'e', 'ю': 'u', 'я': 'a' };

  function norm(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); }

  /* «Звучание» слова латиницей: гласные схлопнуты, похожие согласные сведены — чтобы Ютинс = Uteens */
  function skeleton(word) {
    let s = norm(word).split('').map(ch => (CYR[ch] !== undefined ? CYR[ch] : ch)).join('');
    s = s.replace(/[^a-z]/g, '')
      .replace(/yu|ju/g, 'u').replace(/ya|ja/g, 'a').replace(/zh|dzh|j/g, 'g').replace(/kh/g, 'h')
      .replace(/ph/g, 'f').replace(/ck|q|c(?!h)/g, 'k').replace(/w/g, 'v').replace(/x/g, 'ks')
      .replace(/[aeiouy]+/g, 'a').replace(/(.)\1+/g, '$1');
    return s;
  }

  function words(text) { return norm(text).match(/[a-zа-я0-9]+(?:-[a-zа-я0-9]+)*/g) || []; }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* Слово с русскими окончаниями: «пиксель» → «пиксел(ь|я|ю|ем|е)», «инжинириум» → «инжинириум(а|е|ом)» */
  function wordRe(w) {
    const isCyr = /[а-я]/.test(w);
    const stem = isCyr && w.length >= 5 && /[аяоеуыиюйь]$/.test(w) ? w.slice(0, -1) : w;
    return new RegExp(`(?:^|[^a-zа-я0-9])${escapeRe(stem)}${isCyr ? '[а-я]{0,3}' : '[a-z]{0,2}'}(?![a-zа-я0-9])`, 'i');
  }

  /* Имя из домена. У франшиз адрес «город.бренд.ru» (zelenograd.school-fczenit.ru): берём бренд, а не город —
   * иначе каждое «Зеленоград» в ответе засчитывалось бы как упоминание. У конструкторов (uteens.clients.site) — наоборот */
  const HOSTED = /(?:^|\.)(?:tilda\.ws|clients\.site|business\.site|turbo\.site|wixsite\.com|ucoz\.(?:ru|net)|narod\.ru|nethouse\.ru|taplink\.(?:cc|ws)|flexbe\.(?:ru|com)|(?:com|msk|spb|net|org)\.ru)$/;
  function domainLabel(site) {
    const host = norm(site).replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
    const parts = host.split('.').filter(Boolean);
    if (parts.length < 2) return '';
    const label = HOSTED.test(host) ? (parts.length >= 3 ? parts[parts.length - 3] : '') : parts[parts.length - 2];
    return label && label.length >= 4 && !GENERIC.has(label) ? label : '';
  }

  /* Готовим правила для одного бизнеса: name — название (из карточки), aliases — синонимы через запятую, site — сайт */
  function build({ name = '', aliases = '', site = '', related: relatedNames = '' } = {}) {
    const phrases = [];   // ищем целиком
    const related = [];   // части составного названия: упоминание не засчитываем ни вам, ни конкурентам
    const cores = [];     // отличительные слова — ищем с падежами и другой азбукой
    const sources = [name, ...String(aliases || '').split(/[,;]+/)].map(x => String(x || '').trim()).filter(Boolean);
    for (const src of sources) {
      const clean = norm(src).replace(/[«»"'()]/g, ' ').replace(/\s+/g, ' ').trim();
      if (clean.length >= 3) phrases.push(clean);
      const quoted = src.match(/[«"]([^«»"]{3,40})[»"]/);
      if (quoted) phrases.push(norm(quoted[1]).trim());
      const ws = clean.split(/[\s.,]+/).filter(Boolean);
      // Отличительные слова: не родовые, не инициалы; составные через дефис — частями
      const parts = [];
      for (const w of ws) for (const p of w.split('-')) if (p.length >= 3 && !GENERIC.has(p) && !GENERIC_STEM.test(p) && !/^\d+$/.test(p)) parts.push(p);
      // Название без родового слова в начале: «клиника доктор плюс» → «доктор плюс»
      let k = 0;
      while (k < ws.length - 1 && CATEGORY.has(ws[k])) k++;
      const tail = ws.slice(k).join(' ');
      // Короткое название из обычных слов («Яркие дети», «Доктор Плюс») — только фразой целиком:
      // одно слово «яркие» встречается в любом тексте
      const shortPlain = ws.length <= 3 && !ws.some(w => w.includes('-'))
        && (!parts.length || GENERIC.has(ws[ws.length - 1]) || parts.length >= 2);
      if (shortPlain) {
        if (tail.length >= 5) phrases.push(tail);
        continue;
      }
      // Иначе главное слово — самое длинное из первых двух отличительных
      const firstTwo = parts.slice(0, 2).sort((a, b) => b.length - a.length);
      if (firstTwo.length && firstTwo[0].length >= 4) cores.push(firstTwo[0]);
      // Составное через дефис («Зенит-Чемпионика»): часть «Зенит» — не вы (может быть футбольный клуб), но и не конкурент
      for (const w of ws) if (w.includes('-')) for (const p of w.split('-')) if (p.length >= 4 && !GENERIC.has(p) && !GENERIC_STEM.test(p)) related.push(p);
    }
    // Другие названия той же точки (другие карточки бренда, «ФК «ЗЕНИТ»» из заголовка сайта): не засчитываем ни вам, ни конкурентам
    for (const src of String(relatedNames || '').split(/[,;]+/)) {
      const clean = norm(src).replace(/[«»"'()]/g, ' ').replace(/\s+/g, ' ').trim();
      for (const w of clean.split(/[\s-]+/)) if (w.length >= 4 && !GENERIC.has(w) && !GENERIC_STEM.test(w) && !/^\d+$/.test(w)) related.push(w);
    }
    const label = domainLabel(site);
    if (label) cores.push(label.replace(/-/g, ''));
    const uniq = (a) => Array.from(new Set(a.filter(Boolean)));
    const coreList = uniq(cores);
    return {
      phrases: uniq(phrases),
      cores: coreList,
      domain: label,
      skeletons: uniq(coreList.filter(c => c.length >= 5).map(skeleton).filter(k => k.length >= 4)),
      related: uniq(related)
    };
  }

  /* Есть ли бренд в тексте. Возвращает { found, how, match } — how: phrase | word | domain | translit */
  function find(text, m) {
    if (!m || !text) return { found: false };
    const low = norm(text);
    for (const p of m.phrases) if (p.length >= 3 && low.includes(p)) return { found: true, how: 'phrase', match: p };
    for (const c of m.cores) if (wordRe(c).test(low)) return { found: true, how: 'word', match: c };
    if (m.domain && low.includes(m.domain)) return { found: true, how: 'domain', match: m.domain };
    if (m.skeletons.length) {
      for (const w of words(low)) {
        for (const part of w.split('-')) {
          if (part.length < 4) continue;
          const sk = skeleton(part);
          for (const k of m.skeletons) {
            if (sk.startsWith(k) && sk.length <= k.length + 2) return { found: true, how: 'translit', match: part };
          }
        }
      }
    }
    return { found: false };
  }

  function mentions(text, m) { return find(text, m).found; }

  /* Название конкурента из пункта списка — или '', если это не место.
   * Прогон Зенит-Чемпионика 13.12: «Квалификация тренеров», «Возрастные группы» (критерии выбора),
   * «Спортивные школы в Зеленограде» (вид места), «Футбольная школа Динамо в г» (обрезанный хвост с городом) */
  const CRITERIA_RE = /^(квалификац|инфраструктур|возрастн|программ[аы]\s+(?:обучени|заняти|тренировок)|стоимост|цен[аы](?:\s|$)|расписани|отзыв|расположени|локаци|безопасност|лицензи|опыт(?:\s|$)|методик|услови|оборудовани|атмосфер|пробн|график|удобств|размер\s+групп|индивидуальн|результат|достижени|репутаци|доступност|транспорт|тренерск|педагогическ|наличие|медицинск|страховк|экипировк|дополнительн|бесплатн|скидк|акци|качеств|сервис|отношени)/i;
  const KIND_RE = /^(?:[а-яё-]+\s+){0,2}(?:школ[аы]|секци[ияй]|клуб[ыа]?|центр[ыа]?|студи[ияй]|кружки|кружок|курсы|академи[ия]|организаци[ия]|учреждени[ея]|площадк[иа]|залы?)(?:\s+(?:для|по)\s+.*)?$/i;
  // Площадка, а не конкурент: «Яндекс Карты», «Zoon», «2GIS» пунктом списка
  const PLATFORM_RE = /^(?:яндекс(?:[\s.-]*(?:карт\S*|услуг\S*|поиск\S*|маркет))?|2\s*(?:гис|gis)|google(?:\s*(?:maps|карт\S*))?|zoon|зун|отзовик|otzovik|irecommend|yell|flamp|фламп|профи|profi|авито|avito|yapokupayu|topcheck|orgpage|спр|spr|kidsreview|кудаго|kudago|афиша|вконтакте|vk|telegram|википедия|продокторов|prodoctorov|напоправку|хабр|habr|дзен|sravni|сравни|banki|банки)(?:[\s.]*(?:ру|ru|com|рф))?$/i;
  // «Центр развития ребёнка», «Детский центр на улице Ткачёва» — вид места без названия
  const PLAIN_KIND_RE = /^(?:[а-яё-]+\s+){0,2}(?:центр|школа|студия|клуб|кружок|секция|клиника|салон)\s+(?:(?:раннего\s+)?развития(?:\s+(?:ребёнка|ребенка|детей))?|детского\s+творчества|на\s+(?:улице|ул\.?|проспекте|пр\.?)\s.*)$/i;

  /* Слова нейросети без списка источников: «Источники:» и всё под ним, «Источники поиска: …», «Домены источников: …».
   * Ссылка на ваш сайт в источниках — это «взяла данные», а не «посоветовала»: видимость считаем без неё */
  function answerBody(text) {
    const HEAD = /^[\s*_#>-]*(?:источники|сайты[\s-]*источники|домены\s+источников|использованные\s+источники|ссылки\s+на\s+источники|список\s+источников)[^:\n]{0,40}:?[\s*_]*$/i;
    const LINE = /^[\s*_#>-]*(?:источники(?:\s+поиска)?|домены(?:\s+источников)?|сайты[\s-]*источники)[^:\n]{0,20}:[\s*_]*\S/i;
    const out = [];
    let skip = false, last = 0;
    for (const line of String(text || '').split(/\r?\n/)) {
      const m = line.match(/^\s*\**(\d{1,2})[.)]\s+(.*)/);
      // Источники бывают и внутри пункта: следующий пункт списка возвращает нас к ответу
      if (m && skip && Number(m[1]) === last + 1 && last > 0 && !/^[<\[(*_\s]*(?:https?:|www\.)/i.test(m[2])) skip = false;
      if (HEAD.test(line)) { skip = true; continue; }
      if (LINE.test(line)) continue;
      if (skip) continue;
      if (m) last = Number(m[1]);
      out.push(line);
    }
    return out.join('\n').trim();
  }

  function cleanCompetitorName(cand, line) {
    let c = String(cand || '').replace(/\s+/g, ' ').replace(/[;:,.\s]+$/, '').replace(/[.,;]?\s+(?:адрес|сайт|телефон|метро|м\.)(?:\s.*|:.*)?$/i, '').trim();
    const quoted = /[«"]/.test(String(line || '') + c);
    // Хвост с городом: «… в г. Зеленоград», «… в г» (обрезано на точке), «… в городе Москва», «… в Зеленограде»
    c = c.replace(/\s+(?:в|во)\s+г\.?$/i, '')
      .replace(/\s+(?:в|во)\s+(?:г\.?\s*|городе\s+)[A-ZА-ЯЁ][^,]*$/, '');
    const noTail = c.replace(/\s+(?:в|во)\s+[А-ЯЁ][а-яё-]+[еи]$/, '');
    if (noTail !== c && noTail.split(' ').length >= 2) c = noTail;
    // «Клуб «Генри». Курс «Младший инженер 2.0» — имя заканчивается на закрытой кавычке
    c = c.replace(/^([^«»]*«[^«»]+»)\.\s.*$/, '$1').replace(/\s+(?:у|на|в|во|для|по|от|и|при)$/i, '').trim();
    if (!/\s/.test(c) && GENERIC.has(norm(c))) return '';
    if (!c || PLATFORM_RE.test(c.replace(/[«»"]/g, '').trim())) return '';
    if (!quoted && CRITERIA_RE.test(c)) return '';
    if (!quoted && (KIND_RE.test(c) || PLAIN_KIND_RE.test(c))) return '';
    return c;
  }

  /* Строка про часть составного названия («ФК «ЗЕНИТ»» для «Зенит-Чемпионика»): не вы и не конкурент */
  function related(text, m) {
    const t = norm(text);
    return ((m && m.related) || []).some(w => wordRe(w).test(t));
  }

  /* Ваш сайт среди источников ответа */
  function citesSite(text, m) { return !!(m && m.domain && norm(text).includes(m.domain)); }

  /* Нейросеть назвала вас именем с вашего же сайта («Футбольная школа ФК «ЗЕНИТ»» у «Чемпионики») и взяла данные с этого сайта — это вы */
  function namedBySite(line, fullText, m) { return related(line, m) && citesSite(fullText, m); }

  /* Чем название отличается от других: «Школа робототехники «Айтишкино»» и «Айтишкино» → айтишкино */
  function companyKey(name) {
    const q = String(name || '').match(/[«"]([^«»"]{3,})[»"]/);
    const all = words(q ? q[1] : name);
    const own = all.filter(w => !w.split('-').every(x => GENERIC.has(x) || GENERIC_STEM.test(x) || /^(?:it|ит)$/.test(x)));
    return (own.length ? own : all).join(' ');
  }

  /* Одну компанию нейросеть в разных ответах пишет по-разному — считаем её один раз. Показываем самое полное написание.
   * lists — массивы названий по ответам; возвращает такие же массивы без разнобоя и повторов */
  function unifyCompanies(lists) {
    const best = new Map();
    for (const l of lists) for (const n of l || []) { const k = companyKey(n); if (!best.has(k) || String(n).length > best.get(k).length) best.set(k, String(n)); }
    return lists.map(l => [...new Set((l || []).map(n => best.get(companyKey(n))))]);
  }

  return { build, find, mentions, related, citesSite, namedBySite, companyKey, unifyCompanies, cleanCompetitorName, answerBody, skeleton, GENERIC };
});
