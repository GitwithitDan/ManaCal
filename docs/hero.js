/* ManaCal landing hero: a draggable 12-month window centred on today, cycling through example season sets. */
(function () {
  'use strict';

  // Months from Jan 1 (0 = Jan 1, 12 = next Jan 1). e < s means the season wraps past Dec 31.
  var SETS = [
    {
      title: 'Pro & college sports',
      caption: 'Sports follow the published league calendars, regular season through championship.',
      rows: [
        ['NFL', 'sports', 8.27, 1.45],
        ['NBA', 'sports', 9.63, 5.65],
        ['NHL', 'sports', 8.93, 5.65],
        ['MLB', 'sports', 2.8, 10.0],
        ['College football', 'sports', 7.93, 0.8],
        ['March Madness', 'sports', 2.45, 3.15],
        ['MLS', 'sports', 1.68, 11.2],
        ['WNBA', 'sports', 4.25, 9.65]
      ]
    },
    {
      title: 'Foraging & harvest',
      caption: 'Rough Northeast windows. Your own log redraws them for your ground.',
      rows: [
        ['Ramps', 'plants', 3.0, 4.5],
        ['Morels', 'fungi', 3.4, 4.9],
        ['Strawberries', 'fruit', 5.2, 6.1],
        ['Blueberries', 'fruit', 6.5, 7.8],
        ['Chanterelles', 'fungi', 6.3, 8.8],
        ['Apples', 'fruit', 7.7, 10.5],
        ['Hen of the woods', 'fungi', 8.4, 10.2],
        ['Chestnuts', 'nuts', 8.6, 10.0]
      ]
    },
    {
      title: 'Sky & weather',
      caption: 'Meteor showers, storms and the turn of the leaves, as windows instead of single dates.',
      rows: [
        ['Lyrid meteors', 'sky', 3.45, 3.97],
        ['Perseid meteors', 'sky', 6.55, 7.8],
        ['Geminid meteors', 'sky', 11.13, 11.6],
        ['Atlantic hurricanes', 'weather', 5.0, 11.0],
        ['Tree pollen', 'weather', 2.7, 5.0],
        ['Snow season', 'weather', 10.8, 2.9],
        ['Fireflies', 'wildlife', 5.5, 7.2],
        ['Fall foliage', 'plants', 8.8, 10.3]
      ]
    },
    {
      title: 'Wildlife & fishing',
      caption: 'Migrations, runs and spawns. Rough Northeast windows that shift with the weather.',
      rows: [
        ['Spring warblers', 'wildlife', 3.6, 4.9],
        ['Monarch migration', 'wildlife', 7.8, 9.9],
        ['Hawk migration', 'wildlife', 7.5, 10.5],
        ['Horseshoe crabs', 'wildlife', 4.5, 6.5],
        ['Striped bass run', 'fish', 3.5, 5.5],
        ['Bluefish', 'fish', 5.5, 9.8],
        ['Whale watching', 'wildlife', 4.5, 10.9],
        ['Deer rut', 'wildlife', 9.7, 11.0]
      ]
    },
    {
      title: 'Food & culture',
      caption: 'The things people plan around every year, from sugar shacks to holiday markets.',
      rows: [
        ['Maple sugaring', 'culture', 1.5, 3.3],
        ['Oysters (the “R” months)', 'fish', 8.0, 4.0],
        ['Farmers markets', 'plants', 4.5, 10.9],
        ['Soft-shell crabs', 'fish', 4.3, 8.5],
        ['Cider season', 'fruit', 8.5, 10.9],
        ['Pumpkin patches', 'plants', 8.7, 9.95],
        ['Holiday markets', 'culture', 10.5, 11.8],
        ['Outdoor ice rinks', 'culture', 9.8, 2.5]
      ]
    }
  ];

  var LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  var AUTO_MS = 6500;
  var SPAN = 12; // months visible
  var MAX_DRIFT = 12; // how far the view can be dragged from today, in months

  var root = document.getElementById('heroRibbon');
  if (!root) return;
  var view = document.getElementById('rbView');
  var monthsEl = document.getElementById('rbMonths');
  var lanesEl = document.getElementById('rbLanes');
  var namesEl = document.getElementById('rbNames');
  var todayEl = document.getElementById('rbToday');
  var titleEl = document.getElementById('rbTitle');
  var capEl = document.getElementById('rbCaption');
  var dotsEl = document.getElementById('rbDots');
  var resetBtn = document.getElementById('rbReset');

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var now = new Date();
  var yearStart = new Date(now.getFullYear(), 0, 1);
  var yearEnd = new Date(now.getFullYear() + 1, 0, 1);
  var todayM = ((now - yearStart) / (yearEnd - yearStart)) * 12;
  var home = todayM - SPAN / 2; // left edge that puts today in the middle
  var W = home;

  var idx = 0;
  var timer = null;
  var hovering = false;
  var focused = false;
  var dragging = false;
  var bandEls = [];

  function pct(m) { return ((m - W) / SPAN) * 100; }

  function buildDots() {
    dotsEl.textContent = '';
    SETS.forEach(function (s, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'rb-dot';
      b.setAttribute('aria-label', 'Show ' + s.title);
      b.addEventListener('click', function () { go(i, true); });
      dotsEl.appendChild(b);
    });
  }

  function renderSet() {
    var set = SETS[idx];
    titleEl.textContent = set.title;
    capEl.textContent = 'Example windows. ' + set.caption;
    Array.prototype.forEach.call(dotsEl.children, function (d, i) {
      d.classList.toggle('on', i === idx);
      d.setAttribute('aria-current', i === idx ? 'true' : 'false');
    });
    namesEl.textContent = '';
    lanesEl.textContent = '';
    bandEls = [];
    set.rows.forEach(function (r, i) {
      var name = document.createElement('li');
      name.textContent = r[0];
      name.title = r[0];
      namesEl.appendChild(name);
      var lane = document.createElement('li');
      var s = r[2];
      var e = r[3] < r[2] ? r[3] + 12 : r[3];
      // Three copies (last year, this year, next year) so dragging never runs out of season.
      for (var k = -1; k <= 2; k++) {
        var b = document.createElement('i');
        b.className = 'rb-band ' + r[1];
        b.style.animationDelay = (i * 55) + 'ms';
        lane.appendChild(b);
        bandEls.push({ el: b, s: s + 12 * k, e: e + 12 * k });
      }
      lanesEl.appendChild(lane);
    });
    root.classList.remove('swap');
    void root.offsetWidth;
    root.classList.add('swap');
    place();
  }

  function place() {
    bandEls.forEach(function (b) {
      b.el.style.left = pct(b.s) + '%';
      b.el.style.width = ((b.e - b.s) / SPAN) * 100 + '%';
    });

    monthsEl.textContent = '';
    var first = Math.floor(W);
    for (var m = first; m <= first + SPAN + 1; m++) {
      var mi = ((m % 12) + 12) % 12;
      var line = document.createElement('span');
      line.className = 'rb-mline' + (mi === 0 ? ' yr' : '');
      line.style.left = pct(m) + '%';
      monthsEl.appendChild(line);
      var lab = document.createElement('span');
      lab.className = 'rb-mlab';
      lab.style.left = pct(m + 0.5) + '%';
      lab.textContent = LETTERS[mi];
      monthsEl.appendChild(lab);
      if (mi === 0) {
        var y = document.createElement('span');
        y.className = 'rb-year';
        y.style.left = pct(m) + '%';
        y.textContent = String(now.getFullYear() + Math.floor(m / 12));
        monthsEl.appendChild(y);
      }
    }

    var tp = pct(todayM);
    todayEl.style.left = tp + '%';
    todayEl.classList.toggle('off', tp < 0 || tp > 100);
    resetBtn.hidden = Math.abs(W - home) < 0.25;
  }

  function go(i, manual) {
    idx = (i + SETS.length) % SETS.length;
    renderSet();
    if (manual) restart();
  }

  function stop() { if (timer) { clearInterval(timer); timer = null; } }
  function restart() {
    stop();
    if (reduceMotion) return;
    timer = setInterval(function () {
      if (hovering || focused || dragging || document.hidden) return;
      go(idx + 1, false);
    }, AUTO_MS);
  }

  function clampW(v) { return Math.max(home - MAX_DRIFT, Math.min(home + MAX_DRIFT, v)); }

  // Drag (mouse, touch, pen)
  var startX = 0;
  var startW = 0;
  view.addEventListener('pointerdown', function (ev) {
    if (ev.button !== 0) return;
    dragging = true;
    startX = ev.clientX;
    startW = W;
    view.setPointerCapture(ev.pointerId);
    root.classList.add('dragging');
  });
  view.addEventListener('pointermove', function (ev) {
    if (!dragging) return;
    var dx = ev.clientX - startX;
    W = clampW(startW - (dx / view.clientWidth) * SPAN);
    place();
  });
  function endDrag(ev) {
    if (!dragging) return;
    dragging = false;
    root.classList.remove('dragging');
    if (ev && view.hasPointerCapture && view.hasPointerCapture(ev.pointerId)) view.releasePointerCapture(ev.pointerId);
  }
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);
  view.addEventListener('dblclick', function () { W = home; place(); });

  view.addEventListener('keydown', function (ev) {
    if (ev.key === 'ArrowLeft') { W = clampW(W - 1); place(); ev.preventDefault(); }
    else if (ev.key === 'ArrowRight') { W = clampW(W + 1); place(); ev.preventDefault(); }
    else if (ev.key === 'Home') { W = home; place(); ev.preventDefault(); }
  });

  resetBtn.addEventListener('click', function () { W = home; place(); });
  document.getElementById('rbPrev').addEventListener('click', function () { go(idx - 1, true); });
  document.getElementById('rbNext').addEventListener('click', function () { go(idx + 1, true); });

  root.addEventListener('mouseenter', function () { hovering = true; });
  root.addEventListener('mouseleave', function () { hovering = false; });
  root.addEventListener('focusin', function () { focused = true; });
  root.addEventListener('focusout', function () { focused = false; });

  buildDots();
  renderSet();
  restart();
})();
