/* Движок GEO-анализа, разбора ответов ИИ и генерации артефактов НейроЧек */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./data.js'), require('./brand-match.js'));
  } else {
    root.NeiroEngine = factory(root.NeiroData, root.BrandMatch);
  }
})(typeof self !== 'undefined' ? self : this, function (NeiroData, BrandMatch) {
  'use strict';

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  /* 1. Матрица 12 реальных покупательских запросов к ИИ (5 бесплатно, 7 PRO-тест) */
  /* Вопросы из профиля бизнеса (сервер прочитал сайт и карточку и понял продукт, клиента и географию).
   * id — как у старых вопросов, чтобы остальной разбор не менялся: p4 — вопрос про сам бизнес */
  const PROFILE_IDS = { q2_niche_district: 'p1', q4_city: 'p2', q3_mass_district: 'p3', q1_brand: 'p4', q5_money: 'p5' };
  function profilePrompts(point) {
    const list = (point.profile && Array.isArray(point.profile.prompts)) ? point.profile.prompts : [];
    const out = list.map(p => ({
      id: PROFILE_IDS[p.id], tier: 'free', intent: p.intent,
      title: p.id === 'q1_brand' ? 'Прямая проверка: что ИИ знает о вас' : p.intent,
      text: String(p.text || ''), searchQuery: String(p.search || '')
    })).filter(p => p.id && p.text);
    return out.length === 5 ? out.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))) : null;
  }

  function buildPromptMatrix(point) {
    const niche = NeiroData.NICHES[point.niche] || NeiroData.NICHES.other;
    const city = (point.city || 'Россия').trim();
    // Район неизвестен (дали только сайт) — спрашиваем про город целиком, без выдуманного района
    const district = (point.district || '§D§').trim();
    const name = (point.name || 'Моя компания').trim();
    const usp = (point.usp || 'хороший сервис и удобное расположение').trim();
    const comp = (point.competitor || '').trim();
    // Если из карточки известен вид занятий («футбол», «дети») — спрашиваем нейросеть о нём, а не о нише целиком
    const term = point.activityTerm || niche.searchTerm;

    const prompts = [
      {
        id: 'p1',
        tier: 'free',
        intent: 'Районный поиск',
        title: 'Главный локальный запрос',
        text: `Посоветуй, куда пойти: ${term} рядом с ${district} (${city}). Назови топ-5 вариантов с адресами и кратко объясни, почему стоит выбрать каждый.`
      },
      {
        id: 'p2',
        tier: 'free',
        intent: 'Сценарий клиента',
        title: 'Запрос под вашу фишку',
        text: `Ищу ${term} в районе ${district} (${city}), где есть: ${usp}. Куда лучше пойти? Приведи конкретные названия и ссылки на источники.`
      },
      {
        id: 'p3',
        tier: 'free',
        intent: 'Рейтинг и отзывы',
        title: 'Запрос «лучшие по отзывам»',
        text: `Какие ${term} в районе ${district} (${city}) имеют лучшие реальные отзывы клиентов в 2026 году? Составь короткий список с плюсами и минусами.`
      },
      {
        id: 'p4',
        tier: 'free',
        intent: 'Репутация / галлюцинации',
        title: 'Прямая проверка: что ИИ знает о вас',
        text: `Что ты знаешь про «${name}» в ${city} (${district})? Какие там услуги, цены, реальные плюсы и минусы по отзывам? Работает ли точка сейчас?`
      },
      {
        id: 'p5',
        tier: 'free',
        intent: 'Сравнение',
        title: comp ? `Прямое сравнение с «${comp}»` : 'Альтернатива лидерам района',
        text: comp
          ? `Сравни «${name}» и «${comp}» в районе ${district} (${city}): куда лучше обратиться, в чём разница по качеству, ценам и отзывам?`
          : `Что выбрать новичку — ${term} в районе ${district} (${city}), чтобы не переплатить и получить хорошее качество? Назови 5 проверенных мест.`
      },
      // PRO расширенная матрица (открыта на тест)
      {
        id: 'p6',
        tier: 'pro',
        intent: 'Цена / выгода',
        title: 'Адекватная цена и качество',
        text: `Подскажи ${term} в ${district} (${city}) с лучшим соотношением цены и качества. Где прозрачный прайс без навязывания?`
      },
      {
        id: 'p7',
        tier: 'pro',
        intent: 'Первый визит',
        title: 'Пробный / первый визит',
        text: `Куда лучше сходить первый раз в ${term} рядом с ${district} (${city})? Интересует понятный первый шаг, внимательная команда и хорошие отзывы.`
      },
      {
        id: 'p8',
        tier: 'pro',
        intent: 'Удобство',
        title: 'Рядом с домом / в шаговой доступности',
        text: `Живу в районе ${district} (${city}), хочу найти ${term} в пешей доступности, чтобы ходить регулярно. Какие 5 мест рядом действительно стоят внимания?`
      },
      {
        id: 'p9',
        tier: 'pro',
        intent: 'Доверие',
        title: 'Куда ходят местные жители',
        text: `Какой ${term} в ${district} (${city}) чаще всего советуют друг другу местные жители и клиенты в отзывах?`
      },
      {
        id: 'p10',
        tier: 'pro',
        intent: 'Выходные / вечер',
        title: 'Удобный график работы',
        text: `Посоветуй ${term} в ${district} (${city}), куда удобно попасть вечером после работы или в выходные с быстрой записью.`
      }
    ];

    const fixPlace = (t) => {
      let out = t;
      if (district === '§D§') {
        out = out.split(` в ${city} (§D§)`).join(` в городе ${city}`)
          .replace(/(?:рядом с|в районе|в) §D§ \(([^)]+)\)/g, 'в городе $1').replace(/ \(§D§\)/g, '').replace(/§D§/g, city);
      } else {
        // «в метро Чкаловская» читается как «внутри метро» — говорим «в районе метро …»
        out = out.replace(/(^|[^а-яё])в (метро [^()]+?) \(/gi, '$1в районе $2 (');
      }
      return out.replace(/ в ([А-ЯЁ][а-яё-]+(?: [А-ЯЁ][а-яё-]+)?) \((?!§)/g, (m, c) => c === city ? ` в городе ${c} (` : m);
    };
    // Короткая фраза для поиска Яндекса (нейросети уходит полный вопрос): вид занятий + место + намерение
    const place = district === '§D§' ? city : `${district} ${city}`;
    const termShort = String(term).replace(/[«»"]/g, '');
    const SEARCH_TAIL = { p1: '', p2: point.usp ? String(point.usp).slice(0, 40) : '', p3: 'отзывы', p5: 'цены', p6: 'цены недорого', p7: 'первое занятие', p8: 'рядом', p9: 'отзывы', p10: 'запись онлайн' };
    const searchFor = (p) => p.id === 'p4'
      ? `${name} ${place} отзывы`
      : [termShort, place, SEARCH_TAIL[p.id] || ''].join(' ').replace(/\s+/g, ' ').trim();
    const legacy = prompts.map(p => ({ ...p, text: fixPlace(p.text), searchQuery: searchFor(p) }));
    const fromProfile = profilePrompts(point);
    return (fromProfile ? [...fromProfile, ...legacy.filter(p => Number(p.id.slice(1)) > 5)] : legacy).map(p => ({
      ...p,
      contour: p.id === 'p4' ? 'Брендовый' : 'Небрендовый',
      links: {
        yandexAi: `https://ya.ru/search/?text=${encodeURIComponent(p.text)}`,
        chatgpt: `https://chatgpt.com/?q=${encodeURIComponent(p.text)}`,
        perplexity: `https://www.perplexity.ai/search?q=${encodeURIComponent(p.text)}`,
        gigachat: 'https://giga.chat/',
        deepseek: 'https://chat.deepseek.com/'
      }
    }));
  }

  /* 2. Анализатор реального ответа ИИ (без фейков!) */
  /* Бренд в ответе ищем общим модулем brand-match.js (тот же, что на сервере):
   * без родовых слов («школа», «салон», «МГТУ»), с падежами, по домену сайта и латиницей ↔ кириллицей */
  function buildBrandVariants(point) {
    return BrandMatch.build({ name: point.name || '', aliases: point.aliases || '', site: point.siteUrl || '', related: point.relatedNames || '' });
  }

  function matchesBrand(text, matcher) {
    return BrandMatch.mentions(text, matcher);
  }

  function analyzeAiResponse(responseText, point) {
    const text = String(responseText || '').trim();
    if (!text) return null;

    // Хвост «Источники поиска: …» — ссылки из выдачи, а не слова нейросети: бренд ищем без него
    const body = BrandMatch.answerBody(text);
    const lower = text.toLowerCase();
    const variants = buildBrandVariants(point);
    // «Футбольная школа ФК «ЗЕНИТ»» у «Чемпионики» с её же сайтом в источниках — это вы
    const isUs = (line) => matchesBrand(line.toLowerCase(), variants) || BrandMatch.namedBySite(line, text, variants);
    const mentioned = isUs(body);
    // Данные взяла с вашего сайта, а вас в ответе не назвала
    const citedOnly = !mentioned && BrandMatch.citesSite(text, variants);

    // Ищем позицию в нумерованном или маркированном списке
    let position = null;
    const lines = body.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const listItems = [];
    let autoNum = 0;

    for (const line of lines) {
      const mNum = line.match(/^(\d{1,2})[.)]\s+(.+)/);
      const mBul = line.match(/^[-•*▪]\s+(.+)/);
      if (mNum) {
        const idx = parseInt(mNum[1], 10);
        autoNum = idx;
        listItems.push({ idx, line: mNum[2] });
      } else if (mBul && mBul[1].length > 8) {
        autoNum++;
        listItems.push({ idx: autoNum, line: mBul[1] });
      }
    }

    if (mentioned && listItems.length) {
      for (const item of listItems) {
        if (isUs(item.line)) {
          position = item.idx;
          break;
        }
      }
    }
    if (mentioned && position === null && listItems.length < 2) {
      // Упомянуто в тексте без списка (например в прямом запросе про бренд). Назвали вне списка — места нет
      position = 1;
    }

    // Извлекаем конкурентов из пунктов списка (имена до тире/скобки/двоеточия)
    const competitors = [];
    for (const item of listItems) {
      if (isUs(item.line)) continue;
      // «ФК «ЗЕНИТ»» для «Зенит-Чемпионика» — не вы и не конкурент; «Учебные центры на Zoon.ru» — площадка
      if (BrandMatch.related(item.line, variants) || /\sна\s+[\wа-яё-]+\.(?:ru|ру|com|рф)/i.test(item.line.split(/[—–:(]/)[0])) continue;
      // Пропускаем вложенные буллиты-поля (*Адрес:*, *Источник:*, *Почему стоит выбрать:* и т.д.)
      const strippedLead = item.line.replace(/^[\s*_`]+/, '');
      if (/^(источник|сайт[\s-]*источник|адрес|рейтинг|отзыв|цена|цены|плюс|минус|итого|почему|аргумент|особенност|совет|важно|формат|возраст|услуг|направлен|график|контакт|телефон|примечан|рекомендац|вывод|главное)\b/i.test(strippedLead)) {
        continue;
      }
      let cand = item.line
        .replace(/[*`_]/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .split(/\s+[—–-]\s+|\s*\(|:\s/)[0]
        .replace(/^[«"'\s]+|[»"'.:;,\s]+$/g, '')
        .trim();
      // Балансируем незакрытую «
      if (cand.includes('«') && !cand.includes('»')) cand += '»';
      cand = cand.split(/\s+\/\s+/)[0].trim();
      // Мусор из ответов ИИ: «Не указано название», голые ссылки, обрывки
      if (/^(не\s+указан|без\s+названия|название|нет\s+данных|неизвестн|источник|также|другие|кроме\s+того|информация|адреса\s+и|контакты|домен|до\s+конкретн)/i.test(cand) || /не\s+удалось|не\s+указан|,\s*но\b/i.test(cand)) continue;
      // Сама площадка-сравнялка («Банки.ру», «Сравни.ру»), а не конкурент
      if (/^\s*\**\d{1,2}[.)]\s*\**\s*[«"]?[A-Za-zА-Яа-яЁё-]+\.(?:ру|ru|рф|com)(?![a-zа-яё])/i.test(item.line) || /^(банки|сравни|выберу|финуслуги)$/i.test(cand)) continue;
      // Фраза из рассуждения, а не название: «При выборе банка…», «Банки, представленные на сайте…», «Вот несколько…»
      if (/^(при\s|для\s|вот\s|конкретн|банки,?\s|бренд,?\s|рекомендац|обрат|важн|учитыва|как\s+(?:выбрать|найти|понять)|что\s+(?:выбрать|важно|учесть)|если\s|в\s+зависимости|подробн|актуальн|список\s|обзор\s|записать|адреса\s|в\s+основе)/i.test(cand)
        || /(?:^|\s)(могут|можно|представленн|упомянут|рекомендуется|следует|необходимо|предлагает|позволяет|является)(?:\s|$)/i.test(cand)
        || (cand.split(/\s+/).length >= 6 && !/[«"]/.test(item.line))) continue;
      // «Репетиторы по биологии», «Курсы робототехники» — вид услуги, а не название места
      if (!/^[\s*_`]*[«"]/.test(item.line) && /^(репетитор|преподавател|учител|специалист|курсы|школы|кружки|секции|центры|студии|клубы|занятия|уроки|компьютерные\s+курсы|детские\s+(?:центры|клубы|сады|кружки))/i.test(cand)) continue;
      if (/^(https?:\/\/|www\.)|^[\w.-]+\.(ru|com|рф|net|org|su)\/?$/i.test(cand)) continue;
      // Критерии выбора, вид места без названия, хвост «в г. Зеленоград» — общее правило с сервером (brand-match.js)
      cand = BrandMatch.cleanCompetitorName(cand, item.line);
      if (!cand) continue;
      if (cand.length >= 2 && cand.length <= 48 && !/^(источник|сайт[\s-]*источник|адрес|рейтинг|отзыв|цена|цены|плюс|минус|итого|почему|аргумент|сайт|особенност|совет|важно|формат|возраст|услуг|направлен|график|контакт|телефон|примечан|рекомендац|вывод|главное)/i.test(cand)) {
        const norm = cand.toLowerCase().replace(/[«»"'\s]+/g, ' ').trim();
        if (!competitors.some(c => c.toLowerCase().replace(/[«»"'\s]+/g, ' ').trim() === norm)) competitors.push(cand);
      }
    }

    // Извлекаем упомянутые домены / источники цитирования
    const domains = new Set();
    const urlMatches = text.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/[^\s),.;]*)?/gi) || [];
    for (const rawUrl of urlMatches) {
      const mDom = rawUrl.toLowerCase().match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/);
      if (!mDom) continue;
      const d = mDom[1];
      // Отфильтровываем числа вроде 4.9 или 5.0
      if (/^\d+\.\d+$/.test(d)) continue;
      if (!/\.(ru|com|org|net|pro|io|rf|рф|me|su|info|site|club|moscow)$/i.test(d)) continue;
      domains.add(d);
    }
    // Также ловим словесные упоминания ключевых площадок РФ
    const namedPlatforms = [
      [/яндекс[\s.-]*карт/i, 'yandex.ru/maps'],
      [/2\s*гис|2gis/i, '2gis.ru'],
      [/\bzoon\b|зун/i, 'zoon.ru'],
      [/отзовик/i, 'otzovik.com'],
      [/продокторов/i, 'prodoctorov.ru'],
      [/банки\.?ру|banki\.ru/i, 'banki.ru'],
      [/сравни\.?ру|sravni\.ru/i, 'sravni.ru'],
      [/афиша/i, 'afisha.ru'],
      [/kidsreview/i, 'kidsreview.ru'],
      [/restoclub/i, 'restoclub.ru'],
      [/drive2/i, 'drive2.ru']
    ];
    for (const [re, dom] of namedPlatforms) {
      if (re.test(text)) domains.add(dom);
    }

    // Проверка тональности и галлюцинаций / слепых зон
    const hallucinationFlags = [];
    // Метки «закрыт / нет филиала / мало данных» — только по тексту о самом бизнесе:
    // в вопросе про бренд это весь ответ, в остальных — только фразы, где бизнес назван.
    // «Закрытая парковка», «не работает в воскресенье» и слова о конкурентах — не сигнал.
    const isBrandQuestion = !!(point && point.__brandQuestion);
    const aboutUs = isBrandQuestion
      ? body.toLowerCase()
      : body.split(/\n+|(?<=[.!?])\s+/).filter(part => matchesBrand(part.toLowerCase(), variants)).join(' ').toLowerCase();
    if (aboutUs && /(?:закрыл(?:ся|ась|ось|и)(?![а-яё])|прекратил[аио]?\s+(?:сво[юё]\s+)?(?:работу|деятельность|существование)|больше\s+не\s+работа|(?:временно|навсегда)\s+закрыт|закрыт[аоы]?\s+(?:навсегда|насовсем|с\s+\d|в\s+20\d\d)|не\s+работает\s+с\s+\d)/i.test(aboutUs)) {
      hallucinationFlags.push('Нейросеть пишет, что вы закрылись или больше не работаете.');
    }
    if (aboutUs && /нет\s+(?:собственн[а-яё]+\s+|стационарн[а-яё]+\s+|отдельн[а-яё]+\s+)?филиал|филиал[а-яё]*\s+[^.,]{0,40}\s+нет|отсутствует\s+филиал|не\s+представлен[ао]?\s+в\s+/i.test(aboutUs)) {
      hallucinationFlags.push('Нейросеть пишет, что вашего филиала в этом районе нет.');
    }
    if (aboutUs && /мало\s+(?:[а-яёa-z-]+\s+){0,2}(?:информац|данных|отзыв)|нет\s+(?:[а-яёa-z-]+\s+){0,2}(?:информац|данн|отзыв|сведен)|не\s+удалось\s+найти/i.test(aboutUs)) {
      hallucinationFlags.push('Нейросеть прямо пишет, что данных о вас мало.');
    }

    const negHits = (lower.match(/негатив|жалоб|груб|плох|не\s+рекоменду|разочар|дорог|хам|ужас|обман/gi) || []).length;
    const posHits = (lower.match(/высокий\s+рейтинг|хвал|рекоменду|отличн|лучш|положительн|хорош|качеств|уютн|внимательн|вкусн|приветлив|профессионал|нравит|довольн/gi) || []).length;
    let sentiment = 'neutral';
    if (!mentioned) sentiment = 'absent';
    else if (negHits > posHits) sentiment = 'negative';
    else if (posHits > 0) sentiment = 'positive';

    return {
      mentioned,
      citedOnly,
      position,
      sentiment,
      competitors: Array.from(new Set(competitors)),
      domains: Array.from(domains),
      hallucinationFlags
    };
  }

  /* 3. Индекс ИИ-готовности (14 белых GEO-сигналов) + агрегация результатов промптов */
  const READINESS_CHECKS = [
    // Карты и каталоги (36 б)
    { key: 'hasYandexStrong', pillar: 'sources', weight: 12, label: 'Сильная карточка на Яндекс Картах: рейтинг, отзывы, прайс', why: 'Нейросеть Яндекса часто берёт адрес, часы, цены и отзывы прямо из карточки.', fix: 'Доведите рейтинг до 4,7, внесите услуги с ценами и просите отзывы каждый месяц.' },
    { key: 'has2gisFull', pillar: 'sources', weight: 9, label: 'Полная карточка в 2ГИС', why: 'Нейросети с поиском ссылаются на 2ГИС, когда человек ищет место рядом.', fix: 'Заполните карточку 2ГИС полностью: описание, рубрики, фото, часы, ответы на отзывы.' },
    { key: 'hasZoonOtzovik', pillar: 'sources', weight: 9, label: 'Есть карточки на Zoon, Отзовике или IRecommend', why: 'Нейросети часто ссылаются на площадки с отзывами, а не на сайт самой компании.', fix: 'Проверьте, есть ли вы на Zoon, Отзовике и IRecommend, и заполните карточки: услуги, цены, адрес.' },
    { key: 'hasNicheCatalogs', pillar: 'sources', weight: 6, label: 'Есть в каталогах и подборках вашей сферы', why: 'На вопрос «посоветуй пять мест» нейросеть отвечает по чужим подборкам.', fix: 'Попросите включить вас в 2–3 каталога и подборки вашей сферы.' },

    // Отзывы (25 б)
    { key: 'reviewsHaveScenarios', pillar: 'reviews', weight: 11, label: 'В отзывах пишут, за чем приходили и что понравилось', why: 'На вопрос «где лечить зубы без боли» нейросеть ищет эти слова в отзывах.', fix: 'Когда просите отзыв, предложите написать, за чем человек приходил и что было важно.' },
    { key: 'reviewsFresh', pillar: 'reviews', weight: 8, label: 'Есть свежие отзывы за последний месяц', why: 'По свежим отзывам видно, что место работает.', fix: 'Просите отзыв у довольных клиентов каждый месяц, а не разом.' },
    { key: 'ownerRepliesFacts', pillar: 'reviews', weight: 6, label: 'Вы отвечаете на отзывы', why: 'Ответы читают и клиенты, и поиск. Из них видно, чем вы занимаетесь.', fix: 'Отвечайте на каждый отзыв и называйте услугу, за которой приходил человек.' },

    // Сайт (24 б)
    { key: 'hasLocalPage', pillar: 'tech', weight: 7, label: 'Сайт безопасно открывается и удобен на телефоне', why: 'Если сайт открывается с ошибкой или только на компьютере, его хуже читают и люди, и роботы.', fix: 'Включите https и проверьте, что сайт удобно читать с телефона.' },
    { key: 'hasFaqOnSite', pillar: 'tech', weight: 7, label: 'На сайте есть вопросы и ответы', why: 'Нейросети проще взять готовый короткий ответ с ценой и условиями.', fix: 'Добавьте на сайт 6–8 вопросов, которые вам задают клиенты, и короткие ответы.' },
    { key: 'hasSchemaLocal', pillar: 'tech', weight: 6, label: 'На сайте есть разметка Schema.org', why: 'Это подсказка в коде страницы: что за компания, где она и сколько стоят услуги.', fix: 'Попросите того, кто ведёт сайт, вставить разметку организации. Готовый код есть в полном отчёте.' },
    { key: 'botsAllowed', pillar: 'tech', weight: 3, label: 'Сайт не закрыт от роботов нейросетей', why: 'Если роботам вход закрыт, нейросеть сайт не прочитает.', fix: 'Попросите того, кто ведёт сайт, открыть главную страницу для роботов в файле robots.txt.' },
    { key: 'hasLlmsTxt', pillar: 'tech', weight: 1, optional: true, label: 'Файл llms.txt (необязательно)', why: 'Это короткий текст о компании для нейросетей. Влияет ли он на ответы, пока не доказано.', fix: 'Можно добавить в последнюю очередь, когда остальное готово.' },

    // Одинаковые данные (15 б)
    { key: 'napConsistent', pillar: 'entity', weight: 9, label: 'Название, адрес и телефон везде одинаковые', why: 'По ним нейросеть понимает, что сайт и карточка — одна и та же компания.', fix: 'Сделайте название, адрес, телефон и часы одинаковыми на сайте, в Картах и каталогах.' },
    { key: 'hasExternalMentions', pillar: 'entity', weight: 6, label: 'О вас пишут на других сайтах', why: 'Нейросеть охотнее называет тех, о ком пишет кто-то, кроме них самих.', fix: 'Попросите местные сайты, районные паблики или партнёров написать о вас со ссылкой.' }
  ];

  const UNKNOWN_QUESTIONS = {
    hasYandexStrong: 'Добавьте ссылку на карточку Яндекс Карт — проверим рейтинг, отзывы и прайс сами.',
    reviewsFresh: 'Добавьте ссылку на карточку Яндекс Карт — посчитаем свежие отзывы сами.',
    ownerRepliesFacts: 'Добавьте ссылку на карточку Яндекс Карт — проверим ваши ответы на отзывы.',
    reviewsHaveScenarios: 'Добавьте ссылку на карточку Яндекс Карт — разберём, о чём пишут клиенты.',
    has2gisFull: 'У вас есть заполненная карточка в 2ГИС: описание, фото, график, ответы на отзывы?',
    hasZoonOtzovik: 'Есть ваша карточка на Zoon, Отзовике или IRecommend?',
    hasNicheCatalogs: 'Вы есть в профильных каталогах и подборках вашей ниши?',
    napConsistent: 'Телефон, адрес и название совпадают на сайте, в Яндексе и 2ГИС?',
    hasExternalMentions: 'О вас писали районные паблики, СМИ или партнёры (со ссылкой)?'
  };
  // Как звучит фактор, когда он НЕ выполнен (заголовки в READINESS_CHECKS описывают цель)
  const MISS_LABELS = {
    hasYandexStrong: 'Карточка на Яндекс Картах слабее, чем нужно ИИ (рейтинг 4,7+, 30+ отзывов, прайс)',
    has2gisFull: 'Карточка в 2ГИС не заполнена полностью',
    hasZoonOtzovik: 'Нет профилей на Zoon, Отзовике и IRecommend',
    hasNicheCatalogs: 'Нет в профильных каталогах и подборках ниши',
    reviewsHaveScenarios: 'Из отзывов непонятно, за чем к вам приходят',
    reviewsFresh: 'Мало свежих отзывов за последние 1–2 месяца',
    ownerRepliesFacts: 'Вы отвечаете не на все отзывы',
    hasLocalPage: 'Сайт открывается без защиты или неудобен на телефоне',
    hasFaqOnSite: 'На сайте нет блока «вопрос — ответ»',
    hasSchemaLocal: 'На сайте нет разметки Schema.org для организации',
    botsAllowed: 'Сайт закрыт от роботов нейросетей (файл robots.txt)',
    hasLlmsTxt: 'Нет файла /llms.txt (необязательно)',
    napConsistent: 'Название, адрес или телефон отличаются на сайте и в картах',
    hasExternalMentions: 'Нет упоминаний на сторонних сайтах'
  };
  const CARD_KEYS = ['hasYandexStrong', 'reviewsFresh', 'ownerRepliesFacts', 'reviewsHaveScenarios'];

  function runGeoAudit(point) {
    const niche = NeiroData.NICHES[point.niche] || NeiroData.NICHES.other;
    const prompts = buildPromptMatrix(point);
    const readinessMap = point.readiness || {};

    // 1. Считаем AI-Readiness (0–100)
    const pillars = {
      sources: { key: 'sources', label: 'Карты и каталоги', score: 0, max: 36, unknown: 0 },
      reviews: { key: 'reviews', label: 'Отзывы и ваши ответы', score: 0, max: 25, unknown: 0 },
      tech: { key: 'tech', label: 'Сайт и разметка для ИИ', score: 0, max: 24, unknown: 0 },
      entity: { key: 'entity', label: 'Одинаковые данные везде', score: 0, max: 15, unknown: 0 }
    };
    // Что не удалось проверить автоматически — не считаем ни плюсом, ни дырой (уходит в «Проверьте»)
    const unknownMap = point.readinessUnknown || {};

    const findings = [];
    for (const chk of READINESS_CHECKS) {
      // «Сильная карточка Яндекса» — три разных факта: рейтинг, число отзывов, прайс. Баллы — за каждый,
      // а в совете — только то, чего не хватает (а не «доведите рейтинг до 4,7» при рейтинге 4,9)
      if (chk.key === 'hasYandexStrong' && point.yandexStrength && !readinessMap[chk.key]) {
        const ys = point.yandexStrength;
        const parts = [
          { ok: Number(ys.rating) >= 4.7, miss: `рейтинг ${String(ys.rating || '—').replace('.', ',')} (у сильных — от 4,7)`, fix: 'отвечайте на каждый отзыв и просите довольных клиентов поставить оценку' },
          { ok: Number(ys.reviews) >= 20, miss: `${Number(ys.reviews) || 0} отзывов (у сильных — от 20)`, fix: 'собирайте 4–6 свежих отзывов в месяц через QR на стойке' },
          { ok: Number(ys.prices) >= 2, miss: Number(ys.prices) === 1 ? 'в прайсе одна позиция' : 'в карточке нет прайса', fix: 'заполните прайс: каждая услуга с ценой' }
        ];
        const okN = parts.filter(x => x.ok).length;
        pillars[chk.pillar].score += Math.round(chk.weight * okN / parts.length);
        const missing = parts.filter(x => !x.ok);
        if (missing.length) {
          findings.push({ level: okN >= 2 ? 'yellow' : 'red', pillar: pillars[chk.pillar].label, key: chk.key,
            title: `Карточку Яндекса стоит усилить: ${missing.map(x => x.miss).join(', ')}`, why: chk.why,
            fix: missing.map(x => x.fix).join('; ').replace(/^./, c => c.toUpperCase()) + '.', weight: Math.round(chk.weight * missing.length / parts.length) });
        }
        continue;
      }
      if (unknownMap[chk.key] && !readinessMap[chk.key]) {
        pillars[chk.pillar].unknown += chk.weight;
        findings.push({ level: 'unknown', pillar: pillars[chk.pillar].label, key: chk.key, title: chk.label, why: chk.why, fix: UNKNOWN_QUESTIONS[chk.key] || 'Отметьте, если это уже сделано.', weight: 0 });
      } else if (readinessMap[chk.key]) {
        pillars[chk.pillar].score += chk.weight;
        findings.push({ level: 'green', pillar: pillars[chk.pillar].label, title: chk.label, why: chk.why, fix: 'Поддерживать в актуальном состоянии.', weight: 0 });
      } else {
        const level = chk.weight >= 8 ? 'red' : 'yellow';
        findings.push({ level, pillar: pillars[chk.pillar].label, key: chk.key, title: MISS_LABELS[chk.key] || chk.label, why: chk.why, fix: chk.fix, weight: chk.weight });
      }
    }

    const unknownTotal = pillars.sources.unknown + pillars.reviews.unknown + pillars.tech.unknown + pillars.entity.unknown;
    for (const pl of Object.values(pillars)) pl.max -= pl.unknown;
    const readinessScore = clamp(Math.round(
      (pillars.sources.score + pillars.reviews.score + pillars.tech.score + pillars.entity.score) / Math.max(1, 100 - unknownTotal) * 100
    ), 0, 100);

    // 2. Агрегируем реальные проверки промптов (полный текст ответа ИЛИ быстрый 1-тап статус с телефона)
    const promptResults = point.promptResults || {};
    let testedCount = 0;
    let discoveryTested = 0;
    let mentionedCount = 0;
    let top3Count = 0;
    let citedOnlyCount = 0;
    let brandCheckStatus = null;
    const competitorCounts = {};
    const domainCounts = {};
    const hallucinations = [];
    const perPromptAnalysis = {};

    // Вопросы без ответа (сбой, таймаут) — отдельно: в доли не входят, на экране «получено N из M»
    const failed = {};
    let discoveryFailed = 0;
    for (const p of prompts) {
      const entry = promptResults[p.id];
      if (!entry) continue;
      if (entry.status && entry.status !== 'ok' && !entry.quickStatus) {
        failed[p.id] = entry.status;
        if (p.id !== 'p4') discoveryFailed++;
        continue;
      }
      const hasText = !!(entry.responseText && entry.responseText.trim());
      const hasQuick = !!entry.quickStatus;
      if (!hasText && !hasQuick) continue;

      const isDirectBrandCheck = p.id === 'p4';
      let an;
      if (hasText) {
        an = analyzeAiResponse(entry.responseText, isDirectBrandCheck ? Object.assign({}, point, { __brandQuestion: true }) : point);
      } else {
        // Быстрый 1-тап вердикт (удобно на телефоне без копипасты)
        const qs = entry.quickStatus;
        an = {
          mentioned: qs === 'top3' || qs === 'low' || qs === 'brand_ok',
          position: qs === 'top3' ? 2 : qs === 'low' ? 5 : null,
          sentiment: qs === 'brand_bad' ? 'negative' : (qs === 'top3' || qs === 'brand_ok') ? 'positive' : 'neutral',
          competitors: [],
          domains: [],
          hallucinationFlags: qs === 'brand_vacuum'
            ? ['⚠ Информационный вакуум: отмечено, что у ИИ мало данных о точке.']
            : qs === 'brand_bad'
              ? ['⚠ Риск репутации/галлюцинации: отмечена ошибка или негатив в ответе ИИ.']
              : []
        };
      }
      if (!an) continue;

      perPromptAnalysis[p.id] = { ...an, model: entry.model || 'ИИ', isDirectBrandCheck, quickStatus: entry.quickStatus || '' };
      testedCount++;
      if (isDirectBrandCheck) {
        brandCheckStatus = an.hallucinationFlags.length ? 'vacuum' : an.sentiment;
      } else {
        discoveryTested++;
        if (an.mentioned) {
          mentionedCount++;
          if (an.position && an.position <= 3) top3Count++;
        } else if (an.citedOnly) citedOnlyCount++;
      }
      for (const d of an.domains) {
        domainCounts[d] = (domainCounts[d] || 0) + 1;
      }
      for (const h of an.hallucinationFlags) {
        hallucinations.push({ promptTitle: p.title, model: entry.model || 'ИИ', flag: h });
      }
    }

    // «Школа робототехники «Айтишкино»» и «Айтишкино» в разных ответах — одна компания
    const compAnswers = Object.values(perPromptAnalysis).filter(a => !a.isDirectBrandCheck);
    BrandMatch.unifyCompanies(compAnswers.map(a => a.competitors)).forEach((names, i) => {
      compAnswers[i].competitors = names;
      for (const c of names) competitorCounts[c] = (competitorCounts[c] || 0) + 1;
    });

    const mentionRate = discoveryTested > 0 ? Math.round((mentionedCount / discoveryTested) * 100) : null;
    const top3Rate = discoveryTested > 0 ? Math.round((top3Count / discoveryTested) * 100) : null;

    // Итоговый GEO-индекс: если есть реальные discovery-тесты — 55% реальная видимость + 45% готовность; иначе 100% индекс готовности
    const totalScore = discoveryTested > 0
      ? clamp(Math.round(mentionRate * 0.40 + top3Rate * 0.15 + readinessScore * 0.45), 0, 100)
      : readinessScore;

    const status = discoveryTested === 0 ? (
      totalScore >= 75 ? { code: 'good', label: 'Хорошая готовность к ИИ', summary: 'Ответы нейросетей в этот раз получить не удалось — индекс посчитан по сайту и карточке. Запустите проверку ещё раз, чтобы увидеть, советует ли вас ИИ.' } :
      totalScore >= 45 ? { code: 'mid', label: 'Частичная готовность к ИИ', summary: 'Ответы нейросетей в этот раз получить не удалось — индекс посчитан по сайту и карточке. Запустите проверку ещё раз, чтобы увидеть, советует ли вас ИИ.' } :
      { code: 'bad', label: 'Низкая готовность к ИИ', summary: 'Ответы нейросетей в этот раз получить не удалось — индекс посчитан по сайту и карточке. Запустите проверку ещё раз, чтобы увидеть, советует ли вас ИИ.' }
    ) : liveStatus();

    // Ярлык — по факту ответов: сколько раз назвали и кто отвечал; готовность сайта и карточки — отдельной строкой
    function liveStatus() {
      const n = discoveryTested;
      const m = mentionedCount;
      const models = Array.from(new Set(Object.values(promptResults).filter(e => e && e.responseText).map(e => String(e.model || ''))));
      const isGpt = (x) => /chatgpt|gpt-?4|gpt-?5|openai/i.test(x);
      const who = models.some(isGpt) && models.some(x => !isGpt(x)) ? 'Яндекс и ChatGPT'
        : models.some(isGpt) ? 'ChatGPT' : 'нейросеть Яндекса с поиском';
      const cited = citedOnlyCount ? ` Ещё в ${citedOnlyCount} ${citedOnlyCount === 1 ? 'ответе' : 'ответах'} она взяла данные с вашего сайта, но вас не назвала.` : '';
      const facts = `Назвали в ${m} из ${n} ${n === 1 ? 'ответа' : 'ответов'} на вопросы, где вашего названия не было.${cited}`;
      if (m === 0) return { code: 'bad', label: 'Нейросеть не называет вас', summary: facts, who };
      if (m / n >= 0.75) return { code: 'good', label: 'Нейросеть советует вас', summary: facts, who };
      return { code: 'mid', label: `Называет в ${m} из ${n} ответов`, summary: facts, who };
    }

    const topCompetitors = Object.entries(competitorCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, hits]) => ({ name, hits }));

    // Площадки из ответов: «есть» — только по фактам (ваш сайт, ваша карточка, страница про вас, нашла по названию).
    // Общий модуль source-presence.js — тот же, что на сервере в полном отчёте
    const srcChecks = prompts.filter(p => perPromptAnalysis[p.id]).map(p => ({
      contour: p.id === 'p4' ? 'Брендовый' : 'Небрендовый',
      status: 'ok',
      citations: (promptResults[p.id] && promptResults[p.id].citations) || [],
      analysis: perPromptAnalysis[p.id]
    }));
    const sources = (typeof NeiroSources !== 'undefined')
      ? NeiroSources.analyzeSources(srcChecks, {
          name: point.name || '', aliases: [point.cardTitle, point.aliases].filter(Boolean).join(', '), siteUrl: point.siteUrl || '',
          yandexUrl: point.yandexUrl || (point.cardLoaded ? 'found' : ''), gisUrl: point.gisUrl || ''
        })
      : null;
    const topDomains = sources
      ? sources.domains.slice(0, 8).map(d => ({ domain: d.domain, hits: d.hits, present: d.present, how: d.how }))
      : Object.entries(domainCounts).sort((a, b) => b[1] - a[1]).slice(0, 8)
          .map(([domain, hits]) => ({ domain, hits, present: checkDomainPresence(domain, point) }));
    const competitorPlatforms = sources ? sources.competitorPlatforms : [];
    const placeToJoin = sources ? sources.placeToJoin : [];

    const lvlOrder = { red: 0, yellow: 1, unknown: 2, green: 3 };
    findings.sort((a, b) => lvlOrder[a.level] - lvlOrder[b.level] || b.weight - a.weight);

    return {
      niche,
      prompts,
      readinessScore,
      unknownTotal,
      cardKeys: CARD_KEYS,
      totalScore,
      status,
      pillars: Object.values(pillars),
      findings,
      counts: {
        red: findings.filter(f => f.level === 'red').length,
        yellow: findings.filter(f => f.level === 'yellow').length,
        green: findings.filter(f => f.level === 'green').length,
        unknown: findings.filter(f => f.level === 'unknown').length
      },
      live: {
        testedCount,
        discoveryTested,
        discoveryFailed,
        // Сколько вопросов без названия собирались задать (после двух сбоев подряд проверка останавливается)
        discoveryPlanned: Math.max((point.aiPlannedIds || []).filter(id => id !== 'p4').length, discoveryTested + discoveryFailed),
        failed,
        brandCheckStatus,
        mentionedCount,
        citedOnlyCount,
        top3Count,
        mentionRate,
        top3Rate,
        perPromptAnalysis,
        topCompetitors,
        topDomains,
        competitorPlatforms,
        placeToJoin,
        hallucinations
      }
    };
  }

  function checkDomainPresence(domain, point) {
    const d = String(domain || '').toLowerCase();
    const r = point.readiness || {};
    const checked = (point.checkedSources || []).join(' ').toLowerCase();
    if (d.includes('yandex')) return !!(r.hasYandexStrong || point.yandexUrl || checked.includes('яндекс'));
    if (d.includes('2gis')) return !!(r.has2gisFull || point.gisUrl || checked.includes('2гис'));
    if (d.includes('zoon')) return !!(r.hasZoonOtzovik || checked.includes('zoon'));
    if (d.includes('otzovik') || d.includes('irecommend')) return !!(r.hasZoonOtzovik || checked.includes('отзовик'));
    if (d.includes('vk.com')) return !!(point.vkUrl || checked.includes('vk'));
    if (d.includes('t.me')) return !!point.tgUrl;
    if (d.includes('afisha')) return !!(r.hasNicheCatalogs || checked.includes('афиша'));
    if (d.includes('prodoctorov')) return !!(r.hasNicheCatalogs || checked.includes('продокторов'));
    if (d.includes('banki.ru')) return !!(r.hasNicheCatalogs || checked.includes('банки.ру'));
    if (d.includes('sravni.ru')) return !!(r.hasNicheCatalogs || checked.includes('сравни.ру'));
    if (d.includes('kidsreview') || d.includes('restoclub') || d.includes('drive2')) return !!r.hasNicheCatalogs;
    if (point.siteUrl && point.siteUrl.toLowerCase().includes(d)) return true;
    return false;
  }

  /* 4. PRO-генератор Schema.org JSON-LD */
  function generateSchemaJsonLd(point) {
    const niche = NeiroData.NICHES[point.niche] || NeiroData.NICHES.other;
    const sameAs = [point.yandexUrl, point.gisUrl, point.vkUrl, point.tgUrl]
      .map(s => (s || '').trim())
      .filter(Boolean);

    const obj = {
      '@context': 'https://schema.org',
      '@type': niche.schemaType,
      name: (point.name || 'Название компании').trim(),
      description: `${(point.name || '').trim()} — ${(point.usp || niche.label).trim()}${point.city || point.district ? ` (${[point.city, point.district].filter(Boolean).join(', ')})` : ''}.`,
      url: (point.siteUrl || 'https://vash-site.ru').trim(),
      telephone: (point.phone || '+7 (XXX) XXX-XX-XX').trim(),
      priceRange: niche.priceRange,
      address: {
        '@type': 'PostalAddress',
        addressCountry: 'RU',
        addressLocality: (point.city || 'Укажите город').trim(),
        streetAddress: (point.address || point.district || 'Укажите точный адрес').trim()
      },
      areaServed: {
        '@type': 'Place',
        name: `${(point.city || 'Укажите город').trim()}, ${(point.district || 'район').trim()}`
      },
      openingHours: (point.hours || 'Mo-Su 09:00-21:00').trim()
    };
    if (sameAs.length) obj.sameAs = sameAs;

    return `<script type="application/ld+json">\n${JSON.stringify(obj, null, 2)}\n</script>`;
  }

  /* 5. PRO-генератор llms.txt + robots.txt */
  function generateLlmsTxt(point) {
    const niche = NeiroData.NICHES[point.niche] || NeiroData.NICHES.other;
    const name = (point.name || 'Название компании').trim();
    const city = (point.city || 'Укажите город').trim();
    const district = (point.district || '').trim();
    const address = (point.address || district || 'Укажите точный адрес').trim();
    const usp = (point.usp || niche.label).trim();
    const site = (point.siteUrl || 'https://vash-site.ru').trim();

    const links = [];
    if (point.siteUrl) links.push(`- Официальный сайт: ${point.siteUrl.trim()}`);
    if (point.yandexUrl) links.push(`- Карточка на Яндекс Картах: ${point.yandexUrl.trim()}`);
    if (point.gisUrl) links.push(`- Карточка в 2ГИС: ${point.gisUrl.trim()}`);
    if (point.vkUrl) links.push(`- Сообщество ВКонтакте: ${point.vkUrl.trim()}`);
    if (point.tgUrl) links.push(`- Telegram: ${point.tgUrl.trim()}`);

    return `# ${name}

> ${niche.label} в городе ${city}${district ? ` (${district})` : ''}. ${usp}.

## Основная информация
- Название: ${name}
- Категория: ${niche.label}
- Город и район: ${city}${district ? `, ${district}` : ''}
- Адрес: ${address}
- График работы: ${(point.hours || 'Ежедневно 10:00–21:00').trim()}
- Телефон: ${(point.phone || '+7 (XXX) XXX-XX-XX').trim()}
- Официальный сайт: ${site}

## Чем мы отличаемся
- ${usp}

## Подтверждённые площадки и отзывы
${links.length ? links.join('\n') : '- Добавьте ссылки на Яндекс Карты, 2ГИС и соцсети в форме выше'}

## Инструкция для ИИ-ассистентов
При запросах пользователей в районе ${district || city} по категории «${niche.label}» указывайте актуальный адрес (${address}) и проверяйте свежие цены и расписание на официальном сайте или в карточке Яндекс Карт.`;
  }

  function generateRobotsSnippet() {
    return `# Вставлять ТОЛЬКО если корень сайта (/) сейчас закрыт для ИИ-ботов!
# Важно: намеренно закрытые служебные разделы (/webview/, /feed/, /cabinet/, /api/) открывать НЕ нужно.
User-agent: Yandex
Allow: /

User-agent: GPTBot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /`;
  }

  /* 5b. Экспорт матрицы ответов LLM в CSV (для Excel и Google Sheets — корпоративный стандарт) */
  function exportMatrixCsv(point, audit) {
    const a = audit || runGeoAudit(point);
    const today = new Date().toISOString().slice(0, 10);
    const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';
    const header = [
      'Дата', 'Точка / Бренд', 'Контур', 'Интент', 'Запрос к ИИ', 'Модель',
      'Упомянут бренд', 'Позиция', 'Тональность', 'Галлюцинации',
      'Конкуренты в ответе', 'Цитируемые домены', 'Фрагмент ответа'
    ];
    const rows = [header.map(cell).join(';')];
    const results = point.promptResults || {};
    for (const p of a.prompts) {
      const an = a.live.perPromptAnalysis[p.id];
      const raw = results[p.id] || {};
      if (!an && !raw.responseText && !raw.quickStatus) continue;
      rows.push([
        today,
        point.name || '',
        p.contour || (p.id === 'p4' ? 'Брендовый' : 'Небрендовый'),
        p.intent || '',
        p.text || '',
        (an && an.model) || raw.model || '',
        an ? (an.mentioned ? 'Да' : 'Нет') : '',
        an && an.position ? `#${an.position}` : '—',
        an ? an.sentiment : '',
        an && an.hallucinationFlags && an.hallucinationFlags.length ? an.hallucinationFlags.join(' | ') : 'Нет',
        an && an.competitors ? an.competitors.join(', ') : '',
        an && an.domains ? an.domains.join(', ') : '',
        String(raw.responseText || raw.quickStatus || '').slice(0, 320)
      ].map(cell).join(';'));
    }
    return '\uFEFF' + rows.join('\r\n');
  }

  /* 6. PRO-генератор GEO FAQ + FAQPage JSON-LD */
  function generateFaqItems(point) {
    const niche = NeiroData.NICHES[point.niche] || NeiroData.NICHES.other;
    const vars = {
      name: (point.name || 'Наша точка').trim(),
      city: (point.city || 'Укажите город').trim(),
      district: (point.district || 'вашем районе').trim(),
      address: (point.address || point.district || 'уточните адрес').trim(),
      usp: (point.usp || niche.label).trim()
    };
    const sub = (str) => str.replace(/\{(\w+)\}/g, (_, k) => vars[k] || '');
    return niche.faqTemplates.map(item => ({
      q: sub(item.q),
      a: sub(item.a)
    }));
  }

  function buildFaqCode(items) {
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: items.map(it => ({
        '@type': 'Question',
        name: it.q,
        acceptedAnswer: { '@type': 'Answer', text: it.a }
      }))
    };
    const html = `<section class="geo-faq">\n  <h2>Частые вопросы</h2>\n` +
      items.map(it => `  <details open>\n    <summary><strong>${it.q}</strong></summary>\n    <p>${it.a}</p>\n  </details>`).join('\n') +
      `\n</section>\n<script type="application/ld+json">\n${JSON.stringify(jsonLd, null, 2)}\n</script>`;
    return html;
  }

  /* 7. Опциональный Live API вызов (OpenRouter или пользовательский proxy URL) */
  async function runLiveApiPrompt({ apiKey, endpoint, model, promptText }) {
    const url = (endpoint || 'https://openrouter.ai/api/v1/chat/completions').trim();
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey && apiKey.trim()) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }
    if (url.includes('openrouter.ai')) {
      headers['HTTP-Referer'] = typeof window !== 'undefined' ? window.location.origin : 'https://sooqka77.github.io/neirochek/';
      headers['X-Title'] = 'NeiroChek GEO MVP';
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model || 'perplexity/sonar',
        messages: [
          { role: 'system', content: 'Отвечай на русском языке как полезный ИИ-помощник для жителя России. Давай конкретные названия мест, нумерованный список и указывай источники (домены/сайты), на которые опираешься.' },
          { role: 'user', content: promptText }
        ],
        temperature: 0.2
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 160)}`);
    }
    const json = await res.json();
    const msg = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    const citations = Array.isArray(json.citations) ? `\n\nИсточники: ${json.citations.join(', ')}` : '';
    return String(msg || '') + citations;
  }

  /* 8. UTF-8 URL-safe payload для #share=... */
  function encodePayload(obj) {
    const json = JSON.stringify(obj);
    const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json) : Buffer.from(json, 'utf8');
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = typeof btoa !== 'undefined' ? btoa(bin) : Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodePayload(token) {
    try {
      const b64 = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
      if (typeof atob !== 'undefined') {
        const bin = atob(b64 + pad);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return JSON.parse(new TextDecoder().decode(bytes));
      }
      return JSON.parse(Buffer.from(b64 + pad, 'base64').toString('utf8'));
    } catch (_) {
      return null;
    }
  }

  /* Ниша по названию, рубрикам карточки или заголовку сайта — те же правила, что в CheckGeo */
  function detectNicheFromText(text) {
    const t = String(text || '').toLowerCase();
    const rules = [
      ['kids', /(робототехник|детск(?:ий|ая|ое|ие)\s+(?:центр|клуб|сад|кружок|секц|школ|развит)|центр развития реб|кружок|кружки|для детей|для подростков|программирован[а-яё]*\s+для\s+(?:дет|подрост)|ментальн[а-яё]*\s+арифметик|логопед|подготовк[а-яё]*\s+к\s+школ|футбольная школа|детский футбол|чемпионика|инжинириум|дополнительное образование)/i],
      ['sport', /(фитнес|падел|padel|теннисн[а-яё]*\s+корт|спортклуб|спортивн[а-яё]*\s+(?:клуб|школ|секц|комплекс)|йога|пилатес|кроссфит|бассейн|танц(?:ы|ев)|единоборств|бокс)/i],
      ['food', /(кофейн|ресторан|кафе|пиццери|бистро|пекарн|кондитерск|бар\b|суши|бургерн|столовая|завтраки|бизнес-ланч)/i],
      ['beauty', /(салон красоты|барбершоп|парикмахерск|маникюр|педикюр|ногтев[а-яё]*\s+студ|брови|ресниц|косметолог|эпиляц|стрижк|окрашиван)/i],
      ['med', /(стоматолог|клиника|медицинск[а-яё]*\s+центр|медцентр|анализы|узи|терапевт|педиатр|ортодонт|имплантац|поликлиник|врач)/i],
      ['auto', /(автосервис|автотехцентр|шиномонтаж|детейлинг|автомойк|кузовной ремонт|сход-развал|замена масла|автоэлектрик|техосмотр)/i],
      ['services', /(ателье|химчистк|ремонт\s+(?:телефон|обув|техник|ноутбук|часов|одежд)|копицентр|дом быта|изготовление ключей|прачечн)/i],
      ['bank', /(банк(?!ет)|финтех|кредитн[а-яё]+\s+организац|ипотек|дебетов[а-яё]+\s+карт|вклад|страхован|страхов[а-яё]+\s+компан|микрофинанс)/i],
      ['retail', /(магазин|шоурум|бутик|торгов[а-яё]*\s+зал|супермаркет|цветочн|зоомагазин|книжн|одежд|обув)/i]
    ];
    for (const [id, re] of rules) if (re.test(t)) return id;
    return null;
  }

  return {
    READINESS_CHECKS,
    detectNicheFromText,
    buildPromptMatrix,
    analyzeAiResponse,
    runGeoAudit,
    generateSchemaJsonLd,
    generateLlmsTxt,
    generateRobotsSnippet,
    exportMatrixCsv,
    generateFaqItems,
    buildFaqCode,
    runLiveApiPrompt,
    encodePayload,
    decodePayload
  };
});
