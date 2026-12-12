/* ManaCal landing hero: a draggable 12-month window centred on today (or a fixed calendar year), cycling through example season sets.
   Every row carries the date range it draws and a link to the source it was taken from. */
(function () {
  'use strict';

  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  // Month position from Jan 1 (0 = Jan 1, 12 = next Jan 1). Starts are the first moment of the day, ends the last.
  function startM(md) { var i = MON.indexOf(md[0]); return i + (md[1] - 1) / DIM[i]; }
  function endM(md) { var i = MON.indexOf(md[0]); return i + md[1] / DIM[i]; }
  function label(md) { return md[0] + ' ' + md[1]; }

  // Row: [name, category, [startMon, startDay], [endMon, endDay], source name, source URL, approx?]
  // approx = true when an edge moves year to year or the next dates are not published yet.
  var SETS = [
    {
      title: 'Pro & college sports',
      caption: 'Next published or most recent league dates, regular season through championship.',
      rows: [
        ['NFL', 'sports', ['Sep', 9], ['Feb', 14], 'KTVU: 2026 kickoff Sep 9, Super Bowl LXI Feb 14, 2027', 'https://www.ktvu.com/news/super-bowl-presidents-day-weekend'],
        ['NBA', 'sports', ['Oct', 20], ['Jun', 13], 'NBA.com: 2026-27 tips off Oct 20; 2026 Finals ran Jun 3 to Jun 13', 'https://www.nba.com/news/2026-nba-finals-schedule', true],
        ['NHL', 'sports', ['Sep', 29], ['Jun', 14], 'NHL.com: 2026-27 opens Sep 29; 2026 Cup clinched Jun 14', 'https://www.nhl.com/hurricanes/news/carolina-hurricanes-win-2026-stanley-cup-final', true],
        ['MLB', 'sports', ['Mar', 24], ['Oct', 28], 'MLB.com: 2027 Opening Night Mar 24; 2026 World Series ended Oct 28', 'https://www.mlb.com/news/mlb-2027-schedule-released', true],
        ['College football', 'sports', ['Aug', 29], ['Jan', 25], 'NCAA.com: Week 0 Aug 29, 2026; title game Jan 25, 2027', 'https://www.ncaa.com/news/football/article/2025-01-07/2024-25-college-football-playoff-schedule-dates-tv-channel-sites'],
        ['March Madness', 'sports', ['Mar', 14], ['Apr', 5], 'NCAA.com: Selection Sunday Mar 14; men’s title game Apr 5, 2027', 'https://www.ncaa.com/march-madness'],
        ['MLS', 'sports', ['Feb', 21], ['Dec', 18], 'MLSsoccer.com: 2026 opened Feb 21; MLS Cup Dec 18', 'https://www.mlssoccer.com/'],
        ['WNBA', 'sports', ['May', 8], ['Oct', 31], 'WNBA.com / NBC Sports: 2026 tip-off May 8; Finals from Oct 17, latest possible game Oct 31', 'https://www.wnba.com/schedule', true]
      ]
    },
    {
      title: 'Sky & weather',
      caption: 'Meteor shower activity periods from the American Meteor Society; hurricane season from NOAA.',
      rows: [
        ['Lyrid meteors', 'sky', ['Apr', 14], ['Apr', 30], 'American Meteor Society: active Apr 14 to Apr 30, peak Apr 21-22', 'https://www.amsmeteors.org/meteor-showers/meteor-shower-calendar/'],
        ['Perseid meteors', 'sky', ['Jul', 17], ['Aug', 24], 'American Meteor Society: active Jul 17 to Aug 24, peak Aug 12-13', 'https://www.amsmeteors.org/meteor-showers/meteor-shower-calendar/'],
        ['Orionid meteors', 'sky', ['Oct', 2], ['Nov', 7], 'American Meteor Society: active Oct 2 to Nov 7', 'https://www.amsmeteors.org/meteor-showers/meteor-shower-calendar/'],
        ['Geminid meteors', 'sky', ['Dec', 4], ['Dec', 17], 'American Meteor Society: active Dec 4 to Dec 17, peak Dec 13-14', 'https://www.amsmeteors.org/meteor-showers/meteor-shower-calendar/'],
        ['Atlantic hurricanes', 'weather', ['Jun', 1], ['Nov', 30], 'NOAA: season runs Jun 1 to Nov 30, statistical peak Sep 10', 'https://www.noaa.gov/news-release/noaa-predicts-below-normal-2026-atlantic-hurricane-season']
      ]
    },
    {
      title: 'Wildlife & fishing',
      caption: 'Counts, spawns and legal fishing seasons from the agencies that run them.',
      rows: [
        ['Hawk migration', 'wildlife', ['Aug', 15], ['Dec', 15], 'Hawk Mountain Sanctuary: autumn hawkwatch Aug 15 to Dec 15, broad-wing peak mid-September', 'https://www.hawkmountain.org/news/visitors/hawk-mountain-welcomes-visitors-for-the-2026-autumn-migration-season'],
        ['Monarch migration', 'wildlife', ['Aug', 1], ['Nov', 30], 'Monarch Watch via Farmers’ Almanac: leaves the north in August, reaches Mexico late October to November', 'https://www.farmersalmanac.com/monarch-butterfly-migration', true],
        ['Horseshoe crab spawn', 'wildlife', ['Apr', 25], ['Jun', 30], 'Delaware DNREC: late April through June, peak in May', 'https://www.dnrec.delaware.gov/environmental-protection/fisheries/horseshoe-crabs'],
        ['Striped bass, Hudson', 'fish', ['Apr', 1], ['Nov', 30], 'NY DEC: Hudson River recreational season Apr 1 to Nov 30 (check current slot limits)', 'https://dec.ny.gov/news/press-releases/2024/4/dec-announces-changes-to-recreational-striped-bass-fishing-regulations-in-the-hudson-river'],
        ['Striped bass, NY marine', 'fish', ['Apr', 15], ['Dec', 15], 'The Fisherman, quoting NY DEC: marine waters open Apr 15 to Dec 15', 'https://www.thefisherman.com/article/striped-bass-fishing-season-is-here/']
      ]
    },
    {
      title: 'Food & foraging',
      caption: 'Weather-driven windows from regional guides. Your own log redraws them for your ground.',
      rows: [
        ['Maple sugaring', 'culture', ['Feb', 1], ['Apr', 5], 'Northern Woodlands: tapping from early February, done by early April', 'https://northernwoodlands.org/outside_story/article/sugaring-climate-change', true],
        ['Ramps', 'plants', ['Apr', 10], ['Jun', 7], 'Field & Stream: early to mid April until the first week of June', 'https://www.fieldandstream.com/survival-food/how-to-forage-ramps', true],
        ['Morels', 'fungi', ['May', 1], ['May', 31], 'Penn State foods lab column: morels typically come in May, weather permitting', 'https://aol.com/popularity-wild-leeks-ramping-where-094500419.html', true],
        ['Soft-shell crabs', 'fish', ['May', 1], ['Sep', 30], 'Maryland Manual: generally available May through September', 'https://msa.maryland.gov/msa/mdmanual/01glance/html/seafood.html']
      ]
    }
  ];

  var LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  var AUTO_MS = 6500;
  var SPAN = 12; // months visible
  var MAX_DRIFT = 12; // how far the rolling view can be dragged from today, in months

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
  var toggleBtns = Array.prototype.slice.call(root.querySelectorAll('.rb-toggle button'));

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var now = new Date();
  var yearStart = new Date(now.getFullYear(), 0, 1);
  var yearEnd = new Date(now.getFullYear() + 1, 0, 1);
  var todayM = ((now - yearStart) / (yearEnd - yearStart)) * 12;

  var mode = 'roll'; // 'roll' = 12 months centred on today, draggable; 'cal' = this calendar year, Jan to Dec
  var home = todayM - SPAN / 2; // left edge for the current mode
  var W = home;

  var idx = 0;
  var timer = null;
  var hovering = false;
  var focused = false;
  var dragging = false;
  var bandEls = [];

  function pct(m) { return ((m - W) / SPAN) * 100; }

  function setMode(next) {
    mode = next;
    home = mode === 'cal' ? 0 : todayM - SPAN / 2;
    W = home;
    root.classList.toggle('cal', mode === 'cal');
    toggleBtns.forEach(function (b) {
      var on = b.getAttribute('data-view') === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    view.setAttribute('aria-label', mode === 'cal'
      ? 'Calendar year view, January to December.'
      : 'Year view. Drag, or use the left and right arrow keys, to move through the months.');
    place();
  }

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
    capEl.textContent = 'Names link to their sources. ' + set.caption;
    Array.prototype.forEach.call(dotsEl.children, function (d, i) {
      d.classList.toggle('on', i === idx);
      d.setAttribute('aria-current', i === idx ? 'true' : 'false');
    });
    namesEl.textContent = '';
    lanesEl.textContent = '';
    bandEls = [];
    set.rows.forEach(function (r, i) {
      var dates = label(r[2]) + ' to ' + label(r[3]) + (r[6] ? ' (approximate)' : '');
      var name = document.createElement('li');
      var a = document.createElement('a');
      a.href = r[5];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = r[0];
      a.title = dates + '. Source: ' + r[4];
      name.appendChild(a);
      namesEl.appendChild(name);

      var lane = document.createElement('li');
      var s = startM(r[2]);
      var e = endM(r[3]);
      if (e <= s) e += 12;
      // Copies for last year, this year and the next two so dragging never runs out of season.
      for (var k = -1; k <= 2; k++) {
        var b = document.createElement('i');
        b.className = 'rb-band ' + r[1];
        b.style.animationDelay = (i * 55) + 'ms';
        b.title = r[0] + ': ' + dates;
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
    resetBtn.hidden = mode === 'cal' || Math.abs(W - home) < 0.25;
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

  function clampW(v) {
    if (mode === 'cal') return 0;
    return Math.max(home - MAX_DRIFT, Math.min(home + MAX_DRIFT, v));
  }

  // Drag (mouse, touch, pen). Locked in calendar-year view.
  var startX = 0;
  var startW = 0;
  view.addEventListener('pointerdown', function (ev) {
    if (ev.button !== 0 || mode === 'cal') return;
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
    if (mode === 'cal') return;
    if (ev.key === 'ArrowLeft') { W = clampW(W - 1); place(); ev.preventDefault(); }
    else if (ev.key === 'ArrowRight') { W = clampW(W + 1); place(); ev.preventDefault(); }
    else if (ev.key === 'Home') { W = home; place(); ev.preventDefault(); }
  });

  resetBtn.addEventListener('click', function () { W = home; place(); });
  document.getElementById('rbPrev').addEventListener('click', function () { go(idx - 1, true); });
  document.getElementById('rbNext').addEventListener('click', function () { go(idx + 1, true); });
  toggleBtns.forEach(function (b) {
    b.addEventListener('click', function () { setMode(b.getAttribute('data-view')); });
  });

  root.addEventListener('mouseenter', function () { hovering = true; });
  root.addEventListener('mouseleave', function () { hovering = false; });
  root.addEventListener('focusin', function () { focused = true; });
  root.addEventListener('focusout', function () { focused = false; });

  buildDots();
  setMode('roll');
  renderSet();
  restart();
})();
