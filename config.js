/* Конфиг подключения к единому бэкенду geo-api (Timeweb Cloud Apps).
 * После деплоя sooqka77/geo-api просто впишите сюда ваш URL, например:
 *   backendUrl: 'https://sooqka77-geo-api-xxxx.twc1.net'
 * Также можно временно проверить любой URL, дописав в браузере ?api=https://...
 */
window.NEIRO_CONFIG = {
  backendUrl: 'https://api.checkgeo.ru',
  metrikaId: null,
  /* Оплата по ссылкам PayKeeper (касса ООО «Нука»). Отчёт после оплаты выдаём вручную
   * из /admin/stats по контакту заявки. Когда в geo-api появятся ключи ЮKassa,
   * сервер вернёт mode:'payment' и ссылки ниже перестанут использоваться сами. */
  payLinks: {
    recs_250: 'https://lnk.paykeeper.ru/f2ankQ9d',
    pro_950: 'https://lnk.paykeeper.ru/bD5EZrRT'
  }
};
(function () {
  try {
    var p = new URLSearchParams(window.location.search).get('api');
    if (p && /^https?:\/\//i.test(p)) {
      window.NEIRO_CONFIG.backendUrl = p.replace(/\/+$/, '');
      sessionStorage.setItem('neiro_api_override', window.NEIRO_CONFIG.backendUrl);
    } else if (!window.NEIRO_CONFIG.backendUrl) {
      var saved = sessionStorage.getItem('neiro_api_override');
      if (saved) window.NEIRO_CONFIG.backendUrl = saved;
    }
  } catch (_) {}
})();
