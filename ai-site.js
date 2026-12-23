/* Сцена блока «ИИ-сайт». Сюжет: страница собирается из блоков → кольцо из ролика проходит по ней и читает →
 * факты улетают в ответ нейросети, и там названа компания. Клиника и цены — пример.
 * Всё положение считает frame(t), поэтому неподвижный кадр (reduced motion) — это просто frame(STILL). */
(function (root) {
  'use strict';
  var LOOP = 13.5, STILL = 10, READ_FROM = 3.1, READ_TO = 6.5;
  var HTML =
    '<div class="as-stage" aria-hidden="true">' +
      '<div class="as-ring as-ring-back"></div>' +
      '<div class="as-persp"><div class="as-win">' +
        '<div class="as-bar"><i></i><i></i><i></i><span class="as-url"></span></div>' +
        '<div class="as-b as-nav"><span class="as-logo"><svg width="13" height="13" viewBox="0 0 24 24" fill="#fff"><path d="M7.4 3C4.6 3 3 5.2 3 8c0 2.6 1.2 4 1.6 6.6C5 17.4 5.4 21 7.2 21c1.9 0 1.7-5.6 4.8-5.6s2.9 5.6 4.8 5.6c1.8 0 2.2-3.6 2.6-6.4C19.8 12 21 10.6 21 8c0-2.8-1.6-5-4.4-5C14.6 3 13.7 4 12 4S9.4 3 7.4 3z"/></svg></span><span class="as-f" data-f="0">Ваша клиника</span><em></em></div>' +
        '<div class="as-b as-hero"><b>Стоматология рядом с домом</b><u>Записаться</u>' +
          '<svg viewBox="0 0 100 100"><defs><linearGradient id="asT" x1=".2" y1="0" x2=".75" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#EAF2FF"/><stop offset="1" stop-color="#8FB6F5"/></linearGradient><radialGradient id="asS" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#2F6BE0" stop-opacity=".45"/><stop offset="1" stop-color="#2F6BE0" stop-opacity="0"/></radialGradient></defs>' +
          '<ellipse cx="52" cy="91" rx="30" ry="6" fill="url(#asS)"/>' +
          '<path d="M34 14c-13 0-20 10-20 23 0 11 5 17 7 28 2 13 4 25 12 25 9 0 7-25 19-25s10 25 19 25c8 0 10-12 12-25 2-11 7-17 7-28 0-13-7-23-20-23-9 0-12 5-18 5s-9-5-18-5z" fill="url(#asT)"/>' +
          '<path d="M25 33c1-8 6-12 12-12" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M80 34c1 8-3 13-5 20" fill="none" stroke="#6D9BEA" stroke-opacity=".5" stroke-width="4" stroke-linecap="round"/></svg></div>' +
        '<div class="as-b as-row as-r1"><span>Осмотр</span><b>900 ₽</b></div>' +
        '<div class="as-b as-row as-r2"><span>Чистка зубов</span><b class="as-f" data-f="1">3 500 ₽</b></div>' +
        '<div class="as-b as-row as-r3"><span>Лечение кариеса</span><b>от 4 500 ₽</b></div>' +
        '<div class="as-b as-qa"><b>Можно прийти вечером?</b>Да, мы работаем <span class="as-f" data-f="2">до 21:00</span></div>' +
        '<div class="as-b as-foot"><svg width="11" height="13" viewBox="0 0 22 26" fill="#1D4ED8"><path d="M11 0a11 11 0 0 0-11 11c0 8 11 15 11 15s11-7 11-15A11 11 0 0 0 11 0zm0 15a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"/></svg><span class="as-f" data-f="3">ул. Мира, 12</span></div>' +
        '<div class="as-clip"><div class="as-scan"></div></div>' +
      '</div></div>' +
      '<div class="as-ring as-ring-front"></div>' +
      '<div class="as-ans"><div class="as-q">Где почистить зубы вечером?</div><div class="as-who">Ответ нейросети</div>' +
        '<p class="as-a"><span class="as-w">Подойдёт</span> <span class="as-slot" data-s="0">Ваша клиника</span><br><span class="as-w">на</span> <span class="as-slot" data-s="3">ул. Мира, 12</span><br><span class="as-w">Чистка —</span> <span class="as-slot" data-s="1">3 500 ₽</span><br><span class="as-w">открыто</span> <span class="as-slot" data-s="2">до 21:00</span></p>' +
        '<div class="as-src">Источник: <b>vash-site.ru</b></div></div>' +
      '<div class="as-chip">Ваша клиника</div><div class="as-chip">3 500 ₽</div><div class="as-chip">до 21:00</div><div class="as-chip">ул. Мира, 12</div>' +
    '</div>';

  function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function seg(t, a, b) { return clamp((t - a) / (b - a)); }
  function out(x) { return 1 - Math.pow(1 - x, 4); }
  function inOut(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

  function mount(box) {
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';
    box.innerHTML = HTML;
    var $ = function (s) { return box.querySelector(s); }, all = function (s) { return [].slice.call(box.querySelectorAll(s)); };
    var stage = $('.as-stage'), win = $('.as-win'), url = $('.as-url'), scan = $('.as-scan'), ans = $('.as-ans'), q = $('.as-q'), who = $('.as-who'), src = $('.as-src');
    var blocks = all('.as-b'), rings = all('.as-ring'), facts = all('.as-f'), slots = all('.as-slot'), words = all('.as-w'), chips = all('.as-chip');
    // Откуда прилетает каждый блок: x, y, z и наклон
    var FROM = [[-120, -60, 260, -14], [150, -30, 340, 16], [-170, 20, 280, -12], [170, 10, 320, 14], [-150, 30, 300, -10], [140, 50, 340, 12], [-90, 80, 260, -8]];
    var WORD = [0, 0.75, 0.3, 0.55]; // слова появляются вместе со своим фактом
    var URL_TXT = 'vash-site.ru', tall = false, k = 1, path = [], t = 0, last = 0, raf = 0, seen = false, still = matchMedia('(prefers-reduced-motion: reduce)');

    function ringY(tt) { // верх окна → низ окна, потом кольцо остаётся под страницей как подставка
      var top = tall ? 8 : 34, y = top + 20 + inOut(seg(tt, READ_FROM, READ_TO)) * 352;
      return y - (1 - out(seg(tt, 2.5, 3.2))) * 90 + Math.sin(tt * 1.1) * 3 * seg(tt, READ_TO, READ_TO + 1);
    }
    function measure() {
      tall = box.clientWidth < 440;
      box.classList.toggle('is-tall', tall);
      k = box.clientWidth / (tall ? 350 : 560);
      stage.style.transform = 'scale(' + k + ')';
      frame(STILL);
      var r0 = stage.getBoundingClientRect();
      var at = function (el) { var r = el.getBoundingClientRect(); return [(r.left - r0.left + r.width / 2) / k, (r.top - r0.top + r.height / 2) / k]; };
      path = chips.map(function (c, i) {
        var a = at(facts[i]), b = at(slots.filter(function (s) { return +s.dataset.s === i; })[0]);
        // Факт вылетает, когда кольцо дошло до его строки
        var tt = READ_FROM; while (tt < READ_TO && ringY(tt) < a[1]) tt += 0.05;
        return { a: a, b: b, w: c.offsetWidth / 2, h: c.offsetHeight / 2, t0: Math.max(tt, 3.7) };
      });
    }
    function frame(tt) {
      var gone = seg(tt, LOOP - 0.7, LOOP - 0.05), keep = 1 - gone;
      win.style.opacity = seg(tt, 0, 0.35) * keep;
      win.style.transform = 'rotateX(' + (5 - 3 * out(seg(tt, 0, 2.6))) + 'deg) rotateY(' + (tall ? 6 : 11) * (1 + 0.25 * Math.sin(tt * 0.6)) + 'deg) translateY(' + gone * -14 + 'px)';
      url.textContent = URL_TXT.slice(0, Math.round(seg(tt, 0.15, 0.8) * URL_TXT.length));
      blocks.forEach(function (b, i) {
        var p = out(seg(tt, 0.45 + i * 0.17, 1.55 + i * 0.17)), f = FROM[i], n = 1 - p;
        b.style.opacity = clamp(p * 1.6);
        b.style.transform = n < 0.002 ? 'none' : 'translate3d(' + f[0] * n + 'px,' + f[1] * n + 'px,' + f[2] * n + 'px) rotateZ(' + f[3] * n + 'deg) rotateY(' + -f[3] * 2 * n + 'deg)';
      });
      var y = ringY(tt), on = seg(tt, 2.5, 2.9) * keep, step = Math.floor(tt * 10) % 4;
      rings.forEach(function (r) {
        r.style.opacity = on;
        r.style.transform = 'translateY(' + y + 'px) rotate(' + (-5 + Math.sin(tt * 0.9) * 1.5) + 'deg)';
        r.style.backgroundPosition = '0 ' + -156.6 * step + 'px';
      });
      scan.style.transform = 'translateY(' + (y - (tall ? 40 : 66)) + 'px)';
      scan.style.opacity = seg(tt, 2.9, 3.2) * (1 - seg(tt, READ_TO - 0.3, READ_TO + 0.1));
      var a = out(seg(tt, 2.7, 3.4));
      ans.style.opacity = a * keep;
      ans.style.transform = 'translateY(' + ((1 - a) * 26 - gone * 14) + 'px)';
      q.style.opacity = seg(tt, 3, 3.3); who.style.opacity = seg(tt, 3.5, 3.8);
      var landed = [];
      chips.forEach(function (c, i) {
        var m = path[i], hit = 0;
        if (m) {
          var p = seg(tt, m.t0, m.t0 + 0.95), e = inOut(p);
          var x = m.a[0] + (m.b[0] - m.a[0]) * e, yy = m.a[1] + (m.b[1] - m.a[1]) * e - Math.sin(Math.PI * e) * 34;
          c.style.opacity = p > 0 && p < 1 ? 1 : 0;
          c.style.transform = 'translate(' + (x - m.w) + 'px,' + (yy - m.h) + 'px) scale(' + (0.86 + 0.14 * e + Math.sin(Math.PI * e) * 0.12) + ')';
          hit = p; facts[i].classList.toggle('is-read', p > 0);
        } else { hit = tt >= STILL ? 1 : 0; }
        landed[i] = hit >= 1;
      });
      slots.forEach(function (s) { s.style.opacity = landed[+s.dataset.s] ? 1 : 0; });
      var w = seg(tt, 3.9, 7.2);
      words.forEach(function (s, i) { s.style.opacity = seg(w, WORD[i], WORD[i] + 0.2); });
      src.style.opacity = seg(tt, 7.7, 8.1);
    }
    function tick(now) {
      raf = 0; if (!seen || still.matches) return;
      t += Math.min(0.05, (now - last) / 1000); last = now; if (t >= LOOP) t = 0;
      frame(t); raf = requestAnimationFrame(tick);
    }
    function run() {
      if (still.matches) { frame(STILL); return; }
      if (seen && !document.hidden && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
      if ((!seen || document.hidden) && raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    var refit = function () { measure(); frame(still.matches ? STILL : t); };
    refit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
    var w0 = box.clientWidth;
    if (root.ResizeObserver) new ResizeObserver(function () { if (box.clientWidth && box.clientWidth !== w0) { w0 = box.clientWidth; refit(); } }).observe(box);
    if (root.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; run(); }, { threshold: 0.15 }).observe(box);
    document.addEventListener('visibilitychange', run);
    if (still.addEventListener) still.addEventListener('change', run);
    box._aiFrame = function (x) { seen = false; run(); t = x; frame(x); }; // для снимков и проверки
  }
  function mountAll(scope) { [].forEach.call((scope || document).querySelectorAll('[data-ai-scene]'), mount); }
  root.AiSiteScene = { mount: mountAll };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mountAll(); }); else mountAll();
})(window);
