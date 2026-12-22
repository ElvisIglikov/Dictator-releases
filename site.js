(function () {
  'use strict';
  var LANGS = ['kk', 'ru', 'en', 'es', 'fr', 'de', 'it', 'pt', 'zh'];
  var SPEECH = ['kk', 'ru', 'en', 'es', 'fr', 'de', 'it', 'pt'];
  var root = document.documentElement;
  function $(selector) { return document.querySelector(selector); }
  function all(selector, scope) { return Array.prototype.slice.call((scope || document).querySelectorAll(selector)); }
  function saved(key) { try { return localStorage.getItem('dic.' + key); } catch (e) { return null; } }
  function remember(key, value) { try { localStorage.setItem('dic.' + key, value); } catch (e) {  } }
  function plain(html) { var t = document.createElement('template'); t.innerHTML = html; return t.content.textContent.trim(); }
  function primary(tag) { return String(tag || '').toLowerCase().split('-')[0]; }
  function browserLanguages() {
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    return Array.prototype.map.call(list, primary).filter(Boolean);
  }
  var system = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function setMode() { root.dataset.mode = saved('mode') || (system && system.matches ? 'dark' : 'light'); }
  setMode();
  if (system && system.addEventListener) system.addEventListener('change', setMode);
  $('#scheme').addEventListener('click', function () {
    root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
    remember('mode', root.dataset.mode);
  });
  var enSection = $('#en');
  var I18N = window.DICTATOR_I18N = window.DICTATOR_I18N || {};
  function collect(scope, skip) {
    var found = {};
    all('[data-t]', scope).forEach(function (node) {
      var key = node.dataset.t;
      if (skip && skip.contains(node)) return;
      if (!Object.prototype.hasOwnProperty.call(found, key)) found[key] = node.innerHTML.trim();
    });
    return found;
  }
  var BUILT = {
    ru: { keys: ['О', 'Л', 'Д', 'Ж', 'Э', 'Т', 'Ь', 'Б', 'Ю'], dot: '.', clips: 'video/', t: collect(document, enSection) },
    en: { keys: ['J', 'K', 'L', ';', '\'', 'N', 'M', ',', '.'], dot: '/', clips: 'video/en/', t: enSection ? collect(enSection) : {} }
  };
  var lang = 'ru', pack = BUILT.ru;
  function text(key) {
    var value = pack.t ? pack.t[key] : null;
    if (value == null || value === '') value = BUILT.en.t[key];
    if (value == null || value === '') value = BUILT.ru.t[key];
    return value || '';
  }
  var picker = $('#language');
  var pages = all('a[href$=".html"]').map(function (a) { return [a, a.getAttribute('href')]; });
  function apply(code) {
    lang = code;
    pack = BUILT[code] || I18N[code] || BUILT.en;
    root.lang = code;
    all('[data-t]').forEach(function (node) {
      if (!(enSection && enSection.contains(node))) node.innerHTML = text(node.dataset.t);
    });
    all('[data-t-label]').forEach(function (node) { node.setAttribute('aria-label', plain(text(node.dataset.tLabel))); });
    document.title = plain(text('docTitle'));
    var description = $('meta[name=description]');
    if (description) description.setAttribute('content', plain(text('docDesc')));
    pages.forEach(function (page) { page[0].setAttribute('href', page[1] + (code === 'ru' || code === 'kk' ? '' : '#en')); });
    if (picker) picker.value = code;
    $('#available').classList.toggle('no', SPEECH.indexOf(code) < 0);
    keyboard();
    languages();
    show();
    clips();
  }
  function keyboard() {
    var keys = pack.keys && pack.keys.length === 9 ? pack.keys : BUILT.en.keys, dot = pack.dot || BUILT.en.dot;
    all('.keyboard [data-k]').forEach(function (node, i) { node.textContent = keys[i]; });
    all('[data-dot]').forEach(function (node) {
      var badge = node.querySelector('b');
      node.textContent = dot;
      if (badge) node.appendChild(badge);
    });
  }
  function languages() {
    var mine = browserLanguages(), check = $('#check'), name = null;
    all('.langs [data-lang]').forEach(function (item) { item.classList.toggle('current', mine.indexOf(item.dataset.lang) >= 0); });
    try { name = mine[0] && window.Intl && Intl.DisplayNames ? new Intl.DisplayNames([lang], { type: 'language' }).of(mine[0]) : null; }
    catch (e) { name = null; }
    if (!check) return;
    if (!name || name.toLowerCase() === mine[0]) { check.hidden = true; return; }
    var known = SPEECH.indexOf(mine[0]) >= 0;
    check.classList.toggle('no', !known);
    check.querySelector('i').textContent = known ? '✓' : '!';
    check.querySelector('span').textContent = plain(text(known ? 'yes' : 'no')).replace('{lang}', name);
    check.hidden = false;
  }
  var loading = 0;
  function choose(code, keep) {
    if (LANGS.indexOf(code) < 0) code = 'en';
    if (keep) {
      remember('lang', code);
      if (/[?&]lang=/.test(location.search) || /^#(en|download-en)$/.test(location.hash)) {
        try {
          var url = new URL(location.href);
          url.searchParams.delete('lang');
          if (url.hash === '#en') url.hash = '';
          if (url.hash === '#download-en') url.hash = 'download';
          history.replaceState(null, '', url);
        } catch (e) {  }
      }
    }
    var token = ++loading, slow = 0;
    function done(chosen) {
      if (token !== loading) return;
      clearTimeout(slow);
      root.classList.remove('t-wait');
      apply(chosen);
    }
    if (BUILT[code] || I18N[code]) return done(code);
    root.classList.add('t-wait');
    slow = setTimeout(function () { root.classList.remove('t-wait'); }, 1500);
    var script = document.createElement('script');
    script.src = 'i18n/' + code + '.js';
    script.onload = function () { done(I18N[code] ? code : 'en'); };
    script.onerror = function () { done('en'); };
    document.head.appendChild(script);
  }
  function first() {
    var asked = /[?&]lang=([a-z]{2})(?:&|$)/.exec(location.search);
    if (asked && LANGS.indexOf(asked[1]) >= 0) return asked[1];
    if (location.hash === '#en' || location.hash === '#download-en') return 'en';
    var kept = saved('lang');
    if (kept && LANGS.indexOf(kept) >= 0) return kept;
    var mine = browserLanguages();
    for (var i = 0; i < mine.length; i++) if (LANGS.indexOf(mine[i]) >= 0) return mine[i];
    return 'en';
  }
  if (picker) picker.addEventListener('change', function () { choose(picker.value, true); });
  var demo = window.SvetDemo, canvas = $('#svet-demo');
  var listenButton = $('#listen'), listenLabel = $('#listen-label');
  var exampleButton = $('#example'), exampleLabel = $('#example-label'), exampleShort = $('#example-short');
  var caption = $('#caption'), look = $('#look');
  var state = 'idle', sample = null, sampleTimer = 0, theme = 'planet';
  var themes = demo ? demo.themes.map(function (t) { return t.id; }) : [];
  var PHRASE = [2, 6, 8, 7, 5, 7, 4, 1, 0, 0, 3, 7, 9, 8, 6, 5, 7, 8, 6, 3, 1, 0, 4, 8, 7, 5, 6, 8, 7, 4, 1, 0, 0,
                3, 6, 8, 9, 8, 6, 4, 6, 8, 7, 5, 2, 1, 0];
  function show() {
    if (!demo || !listenButton) return;
    var live = state === 'listening', asking = state === 'asking', busy = state === 'processing';
    $('.hero').toggleAttribute('data-active', live || busy || !!sample);
    $('.hero').toggleAttribute('data-busy', busy);
    listenLabel.innerHTML = text(live ? 'stop' : asking ? 'cancel' : 'listen');
    listenButton.disabled = busy;
    listenButton.setAttribute('aria-pressed', String(live || asking));
    if (exampleButton) {
      exampleLabel.innerHTML = text(sample === 'voice' ? 'stop' : 'example');
      if (exampleShort) exampleShort.innerHTML = text(sample === 'voice' ? 'stop' : 'exampleShort');
      exampleButton.setAttribute('aria-pressed', String(sample === 'voice'));
      exampleButton.disabled = live || asking || sample === 'proc' || (busy && sample !== 'voice');
    }
    var key = sample === 'voice' ? 'capShow' : sample === 'proc' ? 'capShowProc'
      : ({ asking: 'capAsk', listening: 'capLive', processing: 'capProc', error: 'capDenied' })[state] || 'capIdle';
    caption.innerHTML = text(key);
    look.textContent = plain(text(theme)) || theme;
  }
  function endSample(toProcessing) {
    clearTimeout(sampleTimer);
    sampleTimer = 0;
    if (demo._debugLevel) demo._debugLevel(null);
    if (toProcessing && sample === 'voice') demo.stop();
    else sample = null;
    show();
  }
  function playSample() {
    if (sample || state === 'listening' || state === 'asking' || state === 'processing') return;
    sample = 'voice';
    if (state === 'error') state = 'idle';
    show();
    var i = 0;
    (function next() {
      if (sample !== 'voice') return;
      if (i >= PHRASE.length) { endSample(true); return; }
      demo._debugLevel(PHRASE[i++] / 10);
      sampleTimer = setTimeout(next, 85);
    })();
  }
  function step(by) {
    var i = themes.indexOf(theme);
    theme = themes[(i + by + themes.length) % themes.length];
    demo.setTheme(theme);
    show();
  }
  function busyMic() { return state === 'listening' || state === 'asking'; }
  if (demo && canvas && demo.mount(canvas, { theme: theme })) {
    $('.hero').classList.add('ready');
    $('.demo .bar').hidden = false;
    if (exampleButton && typeof demo._debugLevel !== 'function') exampleButton.hidden = true;
    demo.onState(function (next) {
      state = next;
      if (next === 'processing' && sample === 'voice') sample = 'proc';
      else if (next === 'idle' && sample === 'proc') sample = null;
      else if ((next === 'asking' || next === 'listening') && sample) { sample = null; clearTimeout(sampleTimer); demo._debugLevel(null); }
      show();
    });
    listenButton.addEventListener('click', function () {
      if (busyMic()) { demo.stop(); return; }
      if (sample === 'voice') endSample(false);
      demo.listen();
    });
    if (exampleButton) exampleButton.addEventListener('click', function () { if (sample === 'voice') endSample(true); else playSample(); });
    $('#prev').addEventListener('click', function () { step(-1); });
    $('#next').addEventListener('click', function () { step(1); });
    addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (busyMic()) demo.stop();
      else if (sample === 'voice') endSample(true);
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden && busyMic()) demo.stop(); });
    addEventListener('pagehide', function () { if (busyMic()) demo.stop(); });
  } else {
    demo = null;
  }
  var still = matchMedia('(prefers-reduced-motion: reduce)');
  var figures = all('.clip[data-clip]');
  var small = matchMedia('(max-width: 42rem)');
  var moves = {
    snimki: [[0, 34, 72], [.96, 34, 72], [1.74, 562, 276], [2.8, 562, 276],
             [3.45, 674, 0], [5.91, 674, 0], [6.84, 34, 72]],
    bufer: [[0, 0, 24], [6.38, 0, 24], [7.35, 558, 78]]
  };
  var phoneMoves = {
    snimki: [[0, 34, 72], [.96, 34, 72], [1.74, 562, 276], [2.8, 562, 276],
             [3.64, 850, 0, 1.41], [5.89, 850, 0, 1.41], [6.84, 34, 72]],
    bufer: [[0, 0, 26], [1.94, 0, 26], [2.85, 386, 28, 1.58],
            [6.38, 386, 28, 1.58], [7.38, 720, 132]],
    temy: [[0, 580, 134], [5.02, 580, 134], [5.75, 594, 138, 2.07],
           [6.62, 594, 138, 2.07], [7.38, 536, 429, 1.8], [9.86, 536, 429, 1.8], [10.6, 580, 134]],
    diktovka: [[0, 132, 100], [.7, 132, 100], [1.3, 128, 158, .86], [9.6, 128, 158, .86], [10.78, 132, 100]]
  };
  var phoneStart = { bufer: .5 };
  function skipStart(video, name) {
    var start = small.matches && phoneStart[name];
    if (start && !video.paused && video.currentTime < start - .05) video.currentTime = start;
  }
  function follow(video, name, seconds) {
    var path = small.matches ? phoneMoves[name] : moves[name];
    if (!path) return;
    var i = 1;
    while (i < path.length - 1 && path[i][0] < seconds) i++;
    var a = path[i - 1], b = path[i], f = Math.min(1, (seconds - a[0]) / (b[0] - a[0]));
    f = f * f * (3 - 2 * f);
    function value(k) { return (1 - f) * a[k] + f * b[k]; }
    video.style.setProperty('--x', value(1));
    video.style.setProperty('--y', value(2));
    video.style.setProperty('--scale', (1 - f) * (a[3] || 1) + f * (b[3] || 1));
  }
  small.addEventListener('change', function () {
    figures.forEach(function (figure) {
      var video = figure.querySelector('video');
      if (!video) return;
      ['--x', '--y', '--scale'].forEach(function (key) { video.style.removeProperty(key); });
      if (video.readyState >= 2) follow(video, figure.dataset.clip, video.currentTime);
    });
  });
  function play(video) {
    video.play().catch(function () {});
  }
  function sync(figure) {
    var video = figure.querySelector('video');
    if (!video) return;
    if (!figure.inView || document.hidden) video.pause();
    else if (!still.matches && !figure.userPaused && video.paused) play(video);
  }
  var visible = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      e.target.inView = e.intersectionRatio >= .15;
      sync(e.target);
    });
  }, { threshold: .15 }) : null;
  document.addEventListener('visibilitychange', function () { figures.forEach(sync); });
  still.addEventListener('change', function () {
    figures.forEach(function (f) { if (still.matches) f.querySelector('video').pause(); else sync(f); });
  });
  function label(figure) {
    var video = figure.querySelector('video'), toggle = figure.querySelector('.toggle');
    video.setAttribute('aria-label', figure.parentNode.querySelector('h3').textContent);
    figure.classList.toggle('playing', !video.paused);
    toggle.title = plain(text(video.paused ? 'play' : 'pause'));
    toggle.setAttribute('aria-label', toggle.title);
  }
  function build(figure) {
    var dir = pack.clips || BUILT.en.clips, name = figure.dataset.clip, old = figure.querySelector('video');
    if (old && figure.dataset.dir === dir) { label(figure); return; }
    if (old) {
      old.pause();
      old.removeAttribute('src');
      old.load();
      old.remove();
    } else {
      figure.appendChild($('#player').content.cloneNode(true));
      if (visible) visible.observe(figure); else figure.inView = true;
    }
    figure.dataset.dir = dir;
    var video = figure.querySelector('template').content.querySelector('video').cloneNode(true);
    video.autoplay = false;
    video.muted = true;
    video.poster = dir + name + '.jpg';
    video.src = dir + name + '.mp4';
    figure.querySelector('.screen').appendChild(video);
    var moving = moves[name] || phoneMoves[name];
    function update() {
      skipStart(video, name);
      if (moving && video.isConnected && (video.paused || !video.requestVideoFrameCallback)) follow(video, name, video.currentTime);
    }
    var tracking = false;
    function track(_, frame) {
      if (video.paused || !video.isConnected) { tracking = false; return; }
      skipStart(video, name);
      follow(video, name, frame.mediaTime);
      video.requestVideoFrameCallback(track);
    }
    function toggle() {
      figure.userPaused = !video.paused;
      if (video.paused) play(video); else video.pause();
    }
    video.onplay = function () {
      if (!video.isConnected) return;
      label(figure);
      if (moving && video.requestVideoFrameCallback && !tracking) {
        tracking = true;
        video.requestVideoFrameCallback(track);
      }
    };
    video.onpause = function () { if (video.isConnected) label(figure); };
    video.ontimeupdate = video.onseeked = video.onloadedmetadata = update;
    figure.querySelector('.toggle').onclick = toggle;
    video.onclick = toggle;
    label(figure);
    sync(figure);
  }
  function clips() { figures.forEach(build); }
  choose(first(), false);
})();
