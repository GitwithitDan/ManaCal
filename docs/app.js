(function () {
  'use strict';

  var API = (window.MANACAL_CONFIG && window.MANACAL_CONFIG.API_BASE || '').replace(/\/$/, '');
  var SESSION_KEY = 'manacal.session';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var CATEGORIES = ['sports', 'culture', 'weather', 'sky', 'fungi', 'plants', 'fruit', 'vegetables', 'nuts', 'fish', 'hunting', 'wildlife', 'other'];
  var CAT_LABELS = { sports: 'Sports', culture: 'Culture & events', weather: 'Weather', sky: 'Sky', fungi: 'Mushrooms & fungi', plants: 'Plants & greens', fruit: 'Fruit & berries', vegetables: 'Vegetables', nuts: 'Nuts', fish: 'Fish', hunting: 'Hunting', wildlife: 'Wildlife', other: 'Other' };
  function catLabel(c) { return CAT_LABELS[c] || c; }
  var BASIS_TEXT = {
    gdd: 'Predicted from your finds and this year’s warmth',
    'personal+shift': 'Your window, shifted for this year',
    personal: 'Your logged window',
    'baseline+shift': 'General season, shifted for this year',
    baseline: 'General season (log entries to personalize)',
    fixed: 'Scheduled season dates',
    none: 'No season set'
  };

  var state = { session: null, me: null, year: new Date().getFullYear(), dash: null, species: null };

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
      else node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysInYear(y) { return isLeap(y) ? 366 : 365; }
  function doyOf(y, m, d) { return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1; }
  function doyLabel(y, doy) {
    var dt = new Date(Date.UTC(y, 0, doy));
    return MONTHS[dt.getUTCMonth()] + ' ' + dt.getUTCDate();
  }
  function pct(doy, n) { return ((doy - 1) / n) * 100; }
  function localToday() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function catColor(cat) { return 'var(--' + (CATEGORIES.indexOf(cat) >= 0 ? cat : 'other') + ')'; }

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (state.session) headers.Authorization = 'Bearer ' + state.session;
    return fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      if (res.status === 401 && state.session) { signOut(); throw new Error('Your session ended. Sign in again.'); }
      var ct = res.headers.get('content-type') || '';
      var p = ct.indexOf('application/json') >= 0 ? res.json() : res.text();
      return p.then(function (data) {
        if (!res.ok) throw new Error((data && data.error) || ('Request failed (' + res.status + ')'));
        return data;
      });
    });
  }

  function notice(text, kind) {
    var box = $('notices');
    var n = el('div', { class: 'notice' + (kind ? ' ' + kind : ''), role: 'status', text: text });
    box.appendChild(n);
    setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 6000);
  }

  // ---------- auth ----------
  function loadSession() {
    try { state.session = localStorage.getItem(SESSION_KEY); } catch (_) { state.session = null; }
  }
  function saveSession(s) {
    state.session = s;
    try { if (s) localStorage.setItem(SESSION_KEY, s); else localStorage.removeItem(SESSION_KEY); } catch (_) { /* private mode */ }
  }
  function signOut() {
    try { if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect(); } catch (_) { /* ignore */ }
    saveSession(null);
    state.me = null;
    state.dash = null;
    showLogin();
  }

  function showLogin() {
    $('nav').hidden = true;
    $('appView').hidden = true;
    $('loginView').hidden = false;
    setupGoogle();
  }
  function showApp() {
    $('loginView').hidden = true;
    $('nav').hidden = false;
    $('appView').hidden = false;
  }

  function handleMagicLink() {
    var m = /[#&]token=([a-f0-9]{64})/.exec(location.hash);
    if (!m) return Promise.resolve(false);
    history.replaceState(null, '', location.pathname + location.search);
    var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return api('/auth/verify', { method: 'POST', body: { token: m[1], tz: tz } }).then(function (r) {
      saveSession(r.session);
      state.me = r.user;
      return true;
    }).catch(function (err) {
      showLogin();
      $('loginMsg').textContent = err.message;
      $('loginMsg').className = 'msg err';
      return false;
    });
  }

  // ---------- Sign in with Google ----------
  // Loads Google's script only when the API reports Google sign-in is configured.
  var googleReady = false;
  function onGoogleCredential(resp) {
    var msg = $('loginMsg');
    msg.className = 'msg';
    msg.textContent = 'Signing in…';
    var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api('/auth/google', { method: 'POST', body: { credential: resp && resp.credential, tz: tz } }).then(function (r) {
      saveSession(r.session);
      state.me = r.user;
      msg.textContent = '';
      enterApp();
    }).catch(function (err) {
      msg.className = 'msg err';
      msg.textContent = err.message;
    });
  }
  function setupGoogle() {
    if (googleReady) return;
    api('/auth/config').then(function (cfg) {
      if (!cfg || !cfg.google || !cfg.googleClientId) return;
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = function () {
        if (!window.google || !google.accounts || !google.accounts.id) return;
        google.accounts.id.initialize({
          client_id: cfg.googleClientId,
          callback: onGoogleCredential,
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true
        });
        var box = $('googleBtn');
        box.textContent = '';
        google.accounts.id.renderButton(box, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          logo_alignment: 'left',
          width: Math.min(340, Math.max(220, box.clientWidth || 300))
        });
        $('googleBox').hidden = false;
        googleReady = true;
      };
      document.head.appendChild(s);
    }).catch(function () { /* Google sign-in stays hidden; email link still works */ });
  }

  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('loginMsg');
    msg.className = 'msg';
    msg.textContent = 'Sending…';
    api('/auth/request', { method: 'POST', body: { email: $('loginEmail').value } }).then(function () {
      msg.textContent = 'Check your email for a sign-in link. It expires in 15 minutes.';
    }).catch(function (err) {
      msg.className = 'msg err';
      msg.textContent = err.message;
    });
  });

  // ---------- data ----------
  function loadDashboard() {
    syncYearSelect();
    return api('/dashboard?year=' + state.year).then(function (d) {
      state.dash = d;
      render();
    }).catch(function (err) { notice(err.message); });
  }
  function syncYearSelect() {
    var sel = $('yearSelect');
    if (!sel) return;
    var have = {};
    Array.prototype.forEach.call(sel.options, function (o) { have[o.value] = true; });
    if (!sel.options.length) {
      var cur = new Date().getFullYear();
      for (var y = cur - 10; y <= cur + 20; y++) sel.appendChild(el('option', { value: String(y), text: String(y) }));
    } else if (!have[String(state.year)]) {
      sel.appendChild(el('option', { value: String(state.year), text: String(state.year) }));
    }
    sel.value = String(state.year);
  }
  function loadSpecies() {
    return api('/species').then(function (s) { state.species = s; return s; });
  }

  // ---------- rendering ----------
  function render() {
    var d = state.dash;
    if (!d) return;
    renderNotices(d);
    renderRipe(d);
    renderGrid(d);
  }

  function renderNotices(d) {
    var box = $('notices');
    clear(box);
    if (!d.hasHome) {
      box.appendChild(el('div', { class: 'notice' },
        'Set a home location in ', el('a', { href: '#', onclick: function (e) { e.preventDefault(); openSettings(); }, text: 'Settings' }),
        ' so ManaCal can adjust for how warm or cold this year is running.'));
    }
    if (d.today && Number.isFinite(d.seasonShift) && d.seasonShift !== 0) {
      var ahead = d.seasonShift < 0;
      box.appendChild(el('div', { class: 'notice info', text:
        'This year is running about ' + Math.abs(d.seasonShift) + ' days ' + (ahead ? 'ahead of' : 'behind') +
        ' your reference years (' + d.refYears.join(', ') + ') by accumulated warmth.' }));
    }
  }

  function renderRipe(d) {
    var strip = $('ripeStrip');
    clear(strip);
    if (!d.today) return;
    var tp = d.today.split('-');
    var onDate = d.isCurrentYear ? '' : ' on ' + MONTHS[Number(tp[1]) - 1] + ' ' + Number(tp[2]);
    d.rows.forEach(function (r) {
      if (r.status !== 'ripe' && r.status !== 'soon') return;
      var text = r.status === 'ripe'
        ? [el('b', { text: r.species.name }), d.isCurrentYear ? ' in season now' : ' in season' + onDate]
        : [el('b', { text: r.species.name }), ' in about ' + r.daysUntil + ' day' + (r.daysUntil === 1 ? '' : 's') + (d.isCurrentYear ? '' : ' from' + onDate)];
      strip.appendChild(el('button', { class: 'chip ' + r.status, type: 'button', onclick: function () { openDetail(r); } }, text));
    });
  }

  function addBlock(track, w, n, cls, color, extra) {
    if (!w) return;
    var segs = w.end >= w.start ? [[w.start, w.end]] : [[w.start, n], [1, w.end]];
    segs.forEach(function (s) {
      var b = el('div', { class: 'blk ' + cls + (extra || '') });
      b.style.left = pct(s[0], n) + '%';
      b.style.width = ((s[1] - s[0] + 1) / n) * 100 + '%';
      if (color) b.style.background = color;
      track.appendChild(b);
    });
  }

  function renderGrid(d) {
    var grid = $('grid');
    clear(grid);
    var n = d.daysInYear;
    var inner = el('div', { class: 'grid-inner' });

    // header: months + astronomical seasons (Meeus)
    var headTrack = el('div', { class: 'track' }, el('div', { class: 'months' }, MONTHS.map(function (m) { return el('span', { text: m }); })));
    if (window.Meeus) {
      window.Meeus.seasons(d.year).forEach(function (s) {
        var dt = s.date;
        var doy = doyOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
        var a = el('span', { class: 'astro', title: s.name + ', ' + dt.toUTCString(), text: s.name.split(' ')[1] + ' ' + MONTHS[dt.getUTCMonth()] + ' ' + dt.getUTCDate() });
        a.style.left = pct(doy + 0.5, n) + '%';
        if (doy > n * 0.92) a.className += ' end';
        else if (doy < n * 0.06) a.className += ' start';
        headTrack.appendChild(a);
      });
    }
    if (d.todayDoy) headTrack.appendChild(todayLine(d.todayDoy, n));
    inner.appendChild(el('div', { class: 'ghead', role: 'row' }, el('div', { class: 'corner', text: d.rows.length + ' tracked' }), headTrack));

    if (!d.rows.length) {
      inner.appendChild(el('div', { class: 'empty' },
        el('p', { text: 'Nothing tracked yet.' }),
        el('p', {}, el('button', { class: 'primary', type: 'button', onclick: openSpecies, text: 'Pick seasons to follow' }), ' or ',
          el('button', { type: 'button', onclick: function () { openLog(); }, text: 'Log an entry' }))));
      grid.appendChild(inner);
      return;
    }

    d.rows.forEach(function (r) {
      var color = catColor(r.species.category);
      var track = el('div', { class: 'gtrack' });
      if (r.baseline) addBlock(track, r.baseline, n, 'baseline', color, (r.baseline.fuzzyStart ? ' fz-s' : '') + (r.baseline.fuzzyEnd ? ' fz-e' : ''));
      if (r.personal) addBlock(track, r.personal, n, 'personal', color);
      if (r.predicted && r.basis !== 'personal' && r.basis !== 'baseline') addBlock(track, r.predicted, n, 'predicted');
      r.finds.forEach(function (f) {
        var fy = Number(f.date.slice(0, 4));
        var doy = Math.min(f.doy, n);
        var dot = el('div', { class: 'find' + (fy === d.year ? '' : ' old'), title: f.date + (f.placeLabel ? ', ' + f.placeLabel : '') });
        dot.style.left = pct(doy + 0.5, n) + '%';
        track.appendChild(dot);
      });
      if (d.todayDoy) track.appendChild(todayLine(d.todayDoy, n));

      var label = el('div', { class: 'glabel' },
        el('div', { class: 'nm' }, (function () { var dot = el('span', { class: 'dot' }); dot.style.background = color; return dot; })(),
          el('span', { text: r.species.name }),
          r.status === 'ripe' || r.status === 'soon' ? el('span', { class: 'status ' + r.status, text: r.status === 'ripe' ? 'now' : 'soon' }) : null),
        el('div', { class: 'meta', text: r.finds.length ? r.finds.length + (r.finds.length === 1 ? ' entry' : ' entries') + (r.watched ? ' · watching' : '') : (r.watched ? 'watching' : '') }));
      inner.appendChild(el('div', { class: 'grow', role: 'row', tabindex: '0',
        onclick: function () { openDetail(r); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r); } } }, label, track));
    });
    grid.appendChild(inner);
    // On narrow screens, scroll the year so today is in view.
    if (d.todayDoy && grid.scrollWidth > grid.clientWidth) {
      var labelW = inner.querySelector('.glabel') ? inner.querySelector('.glabel').offsetWidth : 0;
      var trackW = inner.offsetWidth - labelW;
      grid.scrollLeft = Math.max(0, labelW + (trackW * (d.todayDoy / n)) - grid.clientWidth * 0.6);
    }
  }

  function todayLine(doy, n) {
    var t = el('div', { class: 'todayline', title: state.dash && !state.dash.isCurrentYear ? 'Today\u2019s date in ' + state.year : 'Today' });
    t.style.left = pct(doy + 0.5, n) + '%';
    return t;
  }

  // ---------- dialogs ----------
  function openDialog(content) {
    var body = $('dialogBody');
    clear(body);
    body.appendChild(content);
    var dlg = $('dialog');
    if (!dlg.open) dlg.showModal();
  }
  function closeDialog() { var dlg = $('dialog'); if (dlg.open) dlg.close(); }
  function dlgHeader(title) {
    return el('header', {}, el('h2', { text: title }), el('button', { class: 'ghost', type: 'button', 'aria-label': 'Close', onclick: closeDialog, text: '✕' }));
  }

  function openDetail(r) {
    var y = state.dash.year;
    var w = r.predicted;
    var lines = [];
    if (w) lines.push(el('p', {}, el('b', { text: doyLabel(y, w.start) + ' – ' + doyLabel(y, w.end) }), ' · ' + (BASIS_TEXT[r.basis] || '')));
    if (r.status === 'ripe') lines.push(el('p', { class: 'msg', text: 'In season now.' }));
    else if (r.status === 'soon') lines.push(el('p', { class: 'msg', text: 'Starts in about ' + r.daysUntil + ' days.' }));
    if (r.basis === 'gdd' && r.gddRange) lines.push(el('p', { class: 'hint', text: 'Your finds happened at ' + r.gddRange[0] + '–' + r.gddRange[1] + ' growing degree days (base 10 °C) since Jan 1.' }));
    if (r.species.source && !r.species.custom) lines.push(el('p', { class: 'hint', text: 'General season: ' + r.species.source + '.' }));

    var insights = r.insights.length ? el('ul', { class: 'insights' }, r.insights.map(function (s) { return el('li', { text: s }); })) : el('p', { class: 'hint', text: 'Log finds to see your own patterns: when, where, and in what weather.' });

    var watch = el('input', { type: 'checkbox', checked: r.watched });
    var lead = el('input', { type: 'number', min: '0', max: '60', value: String(r.leadDays), 'aria-label': 'Alert lead days' });
    var saveWatch = el('button', { type: 'button', text: 'Save', onclick: function () {
      api('/watchlist/' + encodeURIComponent(r.species.id), { method: 'PUT', body: { active: watch.checked, leadDays: Number(lead.value) } })
        .then(function () { closeDialog(); notice('Saved.', 'info'); loadDashboard(); }).catch(function (e) { notice(e.message); });
    } });

    var finds = el('ul', { class: 'findlist' }, r.finds.slice().reverse().map(function (f) {
      var wx = f.weather;
      var sub = [f.placeLabel, (f.habitat || []).join(', '), f.quantity,
        wx && wx.precip7 != null ? wx.precip7 + ' mm rain prior week' : null,
        wx && wx.tmean != null ? wx.tmean + ' °C' : null].filter(Boolean).join(' · ');
      return el('li', {},
        el('div', {}, el('div', { text: f.date }), sub ? el('div', { class: 'sub', text: sub }) : null, f.notes ? el('div', { class: 'sub', text: f.notes }) : null),
        el('button', { class: 'ghost', type: 'button', 'aria-label': 'Delete entry from ' + f.date, text: 'Delete', onclick: function () {
          if (!window.confirm('Delete the entry from ' + f.date + '? This cannot be undone.')) return;
          api('/finds/' + f.id, { method: 'DELETE' }).then(function () { closeDialog(); loadDashboard(); }).catch(function (e) { notice(e.message); });
        } }));
    }));

    openDialog(el('div', { class: 'dlg' },
      dlgHeader(r.species.name),
      lines,
      el('h3', { text: 'Your patterns' }), insights,
      el('div', { class: 'row2' },
        el('label', { class: 'check' }, watch, 'Watch and alert me'),
        el('label', {}, 'Alert this many days ahead', lead)),
      el('div', { class: 'actions' },
        el('button', { class: 'primary', type: 'button', text: 'Log an entry', onclick: function () { openLog(r.species.id); } }), saveWatch),
      r.finds.length ? el('h3', { text: 'Your log' }) : null,
      r.finds.length ? finds : null));
  }

  function openLog(preselect) {
    var spPromise = state.species ? Promise.resolve(state.species) : loadSpecies();
    spPromise.then(function (list) {
      var sel = el('select', { required: true },
        el('option', { value: '', text: 'Choose…' }),
        list.map(function (s) { return el('option', { value: s.id, selected: s.id === preselect, text: s.name }); }));
      var date = el('input', { type: 'date', required: true, max: localToday(), value: localToday() });
      var lat = el('input', { type: 'number', step: 'any', min: '-90', max: '90', placeholder: 'home if blank' });
      var lng = el('input', { type: 'number', step: 'any', min: '-180', max: '180', placeholder: 'home if blank' });
      var place = el('input', { type: 'text', maxlength: '80', placeholder: 'e.g. north ridge trail' });
      var habitat = el('input', { type: 'text', maxlength: '200', placeholder: 'e.g. mixed oak, creek bank' });
      var qty = el('input', { type: 'text', maxlength: '40', placeholder: 'e.g. 1 lb, a handful, 3 fish' });
      var notes = el('textarea', { maxlength: '1000' });
      var msg = el('p', { class: 'msg', role: 'status' });
      var geo = el('button', { type: 'button', text: 'Use my current location', onclick: function () {
        if (!navigator.geolocation) { msg.textContent = 'This browser cannot share location.'; return; }
        msg.textContent = 'Getting location…';
        navigator.geolocation.getCurrentPosition(function (p) {
          lat.value = p.coords.latitude.toFixed(4); lng.value = p.coords.longitude.toFixed(4); msg.textContent = '';
        }, function () { msg.textContent = 'Location was not shared.'; }, { enableHighAccuracy: true, timeout: 15000 });
      } });

      var form = el('form', { onsubmit: function (e) {
        e.preventDefault();
        msg.className = 'msg';
        msg.textContent = 'Saving and looking up the weather…';
        var body = { speciesId: sel.value, date: date.value, placeLabel: place.value, habitat: habitat.value, quantity: qty.value, notes: notes.value };
        if (lat.value !== '' && lng.value !== '') { body.lat = Number(lat.value); body.lng = Number(lng.value); }
        api('/finds', { method: 'POST', body: body }).then(function () {
          closeDialog(); notice('Logged.', 'info'); state.species = null; loadDashboard();
        }).catch(function (err) { msg.className = 'msg err'; msg.textContent = err.message; });
      } },
        el('label', {}, 'Season', sel),
        el('label', {}, 'Date', date),
        el('div', { class: 'row2' }, el('label', {}, 'Latitude', lat), el('label', {}, 'Longitude', lng)),
        geo,
        el('p', { class: 'hint', text: 'Exact spots stay in your account only. Weather is looked up for a ~10 km area around the point.' }),
        el('label', {}, 'Place name (optional)', place),
        el('label', {}, 'Habitat tags, comma-separated (optional)', habitat),
        el('label', {}, 'Quantity (optional)', qty),
        el('label', {}, 'Notes (optional)', notes),
        msg,
        el('div', { class: 'actions' }, el('button', { type: 'button', text: 'Cancel', onclick: closeDialog }), el('button', { class: 'primary', type: 'submit', text: 'Save entry' })));
      openDialog(el('div', { class: 'dlg' }, dlgHeader('Log an entry'), form));
    }).catch(function (e) { notice(e.message); });
  }

  function openSpecies() {
    loadSpecies().then(function (list) {
      var ul = el('ul', { class: 'splist' });
      CATEGORIES.forEach(function (cat) {
        var items = list.filter(function (s) { return s.category === cat; });
        if (!items.length) return;
        ul.appendChild(el('li', { class: 'cat-head', text: catLabel(cat) }));
        items.forEach(function (s) {
          var cb = el('input', { type: 'checkbox', checked: s.watched, onchange: function () {
            api('/watchlist/' + encodeURIComponent(s.id), { method: 'PUT', body: { active: cb.checked } })
              .then(function () { s.watched = cb.checked; }).catch(function (e) { cb.checked = !cb.checked; notice(e.message); });
          } });
          ul.appendChild(el('li', {}, el('label', {}, cb, s.name + (s.custom ? ' (yours)' : ''))));
        });
      });

      var name = el('input', { type: 'text', maxlength: '80', required: true });
      var cat = el('select', {}, CATEGORIES.map(function (c) { return el('option', { value: c, text: catLabel(c) }); }));
      function monthSel() { return el('select', {}, MONTH_KEYS.map(function (m, i) { return el('option', { value: m, text: MONTHS[i] }); })); }
      function dayIn(ph) { return el('input', { type: 'number', min: '1', max: '31', placeholder: ph }); }
      var CALS = [['fixed', 'Same dates every year'], ['hebrew', 'Follows the Hebrew calendar'], ['islamic', 'Follows the Islamic calendar'],
        ['chinese', 'Counts from Lunar New Year'], ['easter', 'Counts from Easter']];
      var mode = el('select', {}, CALS.map(function (c) { return el('option', { value: c[0], text: c[1] }); }));
      var sm = monthSel(); var sd = dayIn('First of month'); var em = monthSel(); var ed = dayIn('End of month');
      em.value = 'dec';
      var fixedBox = el('div', {},
        el('div', { class: 'row2' }, el('label', {}, 'Starts (month)', sm), el('label', {}, 'Starts (day, optional)', sd)),
        el('div', { class: 'row2' }, el('label', {}, 'Ends (month)', em), el('label', {}, 'Ends (day, optional)', ed)));
      var HEB = ['Tishri', 'Heshvan', 'Kislev', 'Tevet', 'Shevat', 'Adar', 'Nisan', 'Iyar', 'Sivan', 'Tamuz', 'Av', 'Elul'];
      var ISL = ['Muharram', 'Safar', 'Rabi I', 'Rabi II', 'Jumada I', 'Jumada II', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhul Qadah', 'Dhul Hijjah'];
      var lm = el('select', {});
      var ld = el('input', { type: 'number', min: '1', max: '30', value: '1' });
      var sundown = el('input', { type: 'checkbox' });
      var lunarBox = el('div', {},
        el('div', { class: 'row2' }, el('label', {}, 'Month', lm), el('label', {}, 'Day of month', ld)),
        el('label', { class: 'chk' }, sundown, ' Begins at sundown the evening before'));
      var off = el('input', { type: 'number', min: '-400', max: '400', value: '0' });
      var offLabel = el('label', {}, 'Starts this many days from the anchor', off);
      var offBox = el('div', {}, offLabel);
      var len = el('input', { type: 'number', min: '1', max: '120', value: '7' });
      var lenBox = el('label', {}, 'Lasts (days)', len);
      var fuzzy = el('input', { type: 'checkbox', checked: true });
      var fuzzyLbl = el('label', { class: 'chk' }, fuzzy, ' Edges vary year to year (learn from my finds)');
      var hint = el('p', { class: 'hint' });
      function fillLunar(list, numeric) {
        clear(lm);
        list.forEach(function (n, i) { lm.appendChild(el('option', { value: numeric ? String(i + 1) : n, text: n })); });
      }
      function syncMode() {
        var m = mode.value;
        fixedBox.style.display = m === 'fixed' ? '' : 'none';
        lenBox.style.display = m === 'fixed' ? 'none' : '';
        lunarBox.style.display = (m === 'hebrew' || m === 'islamic') ? '' : 'none';
        offBox.style.display = (m === 'chinese' || m === 'easter') ? '' : 'none';
        if (m === 'hebrew') fillLunar(HEB, false);
        if (m === 'islamic') fillLunar(ISL, true);
        offLabel.firstChild.nodeValue = m === 'easter' ? 'Starts this many days from Easter Sunday (Ash Wednesday is -46)' : 'Starts this many days from Lunar New Year (0 = New Year’s Day)';
        hint.textContent = m === 'fixed' ? 'Repeats each year. Leave the days blank to use whole months.'
          : 'ManaCal works out the dates for every year, so the window moves on its own. Islamic dates can shift a day with moon sighting.';
        if (m !== 'fixed') fuzzy.checked = m === 'islamic';
      }
      mode.addEventListener('change', syncMode);
      syncMode();
      var msg = el('p', { class: 'msg', role: 'status' });
      var add = el('form', { onsubmit: function (e) {
        e.preventDefault();
        var m = mode.value;
        var body = { name: name.value, category: cat.value, fuzzy: fuzzy.checked };
        if (m === 'fixed') {
          body.seasonStart = sm.value; body.seasonStartDay = sd.value; body.seasonEnd = em.value; body.seasonEndDay = ed.value;
        } else {
          body.movable = { calendar: m, lengthDays: len.value };
          if (m === 'hebrew' || m === 'islamic') {
            body.movable.month = lm.value; body.movable.day = ld.value; body.movable.offset = sundown.checked ? -1 : 0;
          } else {
            body.movable.offset = off.value;
          }
        }
        api('/species', { method: 'POST', body: body })
          .then(function () { state.species = null; closeDialog(); notice('Added and watching.', 'info'); loadDashboard(); })
          .catch(function (err) { msg.className = 'msg err'; msg.textContent = err.message; });
      } },
        el('div', { class: 'row2' }, el('label', {}, 'Name', name), el('label', {}, 'Category', cat)),
        el('label', {}, 'When does it happen?', mode),
        fixedBox, lunarBox, offBox, lenBox, hint, fuzzyLbl,
        msg,
        el('div', { class: 'actions' }, el('button', { class: 'primary', type: 'submit', text: 'Add season' })));

      openDialog(el('div', { class: 'dlg' },
        dlgHeader('Seasons'),
        el('p', { class: 'hint', text: 'Check everything you want on your year: games, harvests, migrations, anything with a season. You only pick once; alerts follow.' }),
        ul,
        el('h3', { text: 'Create your own window' }),
        add,
        el('div', { class: 'actions' }, el('button', { type: 'button', text: 'Done', onclick: function () { closeDialog(); loadDashboard(); } }))));
    }).catch(function (e) { notice(e.message); });
  }

  function openSettings() {
    var me = state.me || {};
    var home = me.home || {};
    var label = el('input', { type: 'text', maxlength: '80', value: home.label || '', placeholder: 'e.g. Home, Catskills cabin' });
    var lat = el('input', { type: 'number', step: 'any', min: '-90', max: '90', value: home.lat != null ? String(home.lat) : '' });
    var lng = el('input', { type: 'number', step: 'any', min: '-180', max: '180', value: home.lng != null ? String(home.lng) : '' });
    var lead = el('input', { type: 'number', min: '0', max: '60', value: String(me.leadDays || 7) });
    var alerts = el('input', { type: 'checkbox', checked: me.alertsEnabled !== false });
    var tz = el('input', { type: 'text', maxlength: '64', value: me.tz || Intl.DateTimeFormat().resolvedOptions().timeZone });
    var msg = el('p', { class: 'msg', role: 'status' });
    var geo = el('button', { type: 'button', text: 'Use my current location', onclick: function () {
      if (!navigator.geolocation) { msg.textContent = 'This browser cannot share location.'; return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        lat.value = p.coords.latitude.toFixed(3); lng.value = p.coords.longitude.toFixed(3);
      }, function () { msg.textContent = 'Location was not shared.'; });
    } });
    var form = el('form', { onsubmit: function (e) {
      e.preventDefault();
      var body = { leadDays: Number(lead.value), alertsEnabled: alerts.checked, tz: tz.value };
      if (lat.value !== '' && lng.value !== '') body.home = { lat: Number(lat.value), lng: Number(lng.value), label: label.value };
      api('/me', { method: 'PUT', body: body }).then(function (u) {
        state.me = u; closeDialog(); notice('Settings saved.', 'info'); loadDashboard();
      }).catch(function (err) { msg.className = 'msg err'; msg.textContent = err.message; });
    } },
      el('h3', { text: 'Home location' }),
      el('p', { class: 'hint', text: 'Used to measure how warm this year is running compared with past years, and as the default spot for finds.' }),
      el('label', {}, 'Label', label),
      el('div', { class: 'row2' }, el('label', {}, 'Latitude', lat), el('label', {}, 'Longitude', lng)),
      geo,
      el('h3', { text: 'Alerts' }),
      el('label', { class: 'check' }, alerts, 'Email me when watched species come into season'),
      el('label', {}, 'Default days of warning', lead),
      el('label', {}, 'Time zone', tz),
      msg,
      el('div', { class: 'actions' },
        el('a', { href: '#', text: 'Download my finds (CSV)', onclick: function (e) { e.preventDefault(); downloadCsv(); } }),
        el('button', { type: 'button', text: 'Cancel', onclick: closeDialog }),
        el('button', { class: 'primary', type: 'submit', text: 'Save' })));
    openDialog(el('div', { class: 'dlg' }, dlgHeader('Settings (' + (me.email || '') + ')'), form));
  }

  function downloadCsv() {
    fetch(API + '/finds.csv', { headers: { Authorization: 'Bearer ' + state.session } }).then(function (r) {
      if (!r.ok) throw new Error('Download failed.');
      return r.blob();
    }).then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = el('a', { href: url, download: 'manacal-finds.csv' });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    }).catch(function (e) { notice(e.message); });
  }

  // ---------- wiring ----------
  $('yearSelect').addEventListener('change', function () { state.year = parseInt(this.value, 10); loadDashboard(); });
  $('prevYear').addEventListener('click', function () { state.year -= 1; loadDashboard(); });
  $('nextYear').addEventListener('click', function () { state.year += 1; loadDashboard(); });
  $('logBtn').addEventListener('click', function () { openLog(); });
  $('speciesBtn').addEventListener('click', openSpecies);
  $('settingsBtn').addEventListener('click', openSettings);
  $('signOutBtn').addEventListener('click', signOut);
  $('dialog').addEventListener('click', function (e) { if (e.target === $('dialog')) closeDialog(); });

  function enterApp() {
    if (!state.session) { showLogin(); return; }
    var meP = state.me ? Promise.resolve(state.me) : api('/me');
    meP.then(function (me) {
      state.me = me;
      showApp();
      loadDashboard();
      if (!me.home && !sessionStorage.getItem('manacal.welcomed')) {
        sessionStorage.setItem('manacal.welcomed', '1');
        openSpecies();
      }
    }).catch(function () { showLogin(); });
  }

  function start() {
    loadSession();
    handleMagicLink().then(enterApp);
  }
  start();
})();
