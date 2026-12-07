/* Travel Intelligence Agent — advisor page behavior (no framework). Everything degrades without JS:
   tabs fall back to ?tab= links, chat posts a normal form, images keep their labeled placeholder. */
(function () {
  'use strict';
  document.documentElement.classList.remove('no-js');

  function sameOriginPost(url, data) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, credentials: 'same-origin', body: JSON.stringify(data) });
  }

  /* Example requests fill the search box. */
  document.querySelectorAll('[data-example]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var box = document.getElementById('request');
      if (!box) return;
      box.value = btn.getAttribute('data-example');
      box.focus();
    });
  });

  /* Broken images: swap to a labeled placeholder and tell the server (logged for the admin). */
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.closest('.photo')) return;
    var fig = img.closest('.photo');
    if (fig.classList.contains('broken')) return;
    fig.classList.add('broken');
    var label = fig.querySelector('.photo-label');
    if (label) label.textContent = 'Photo unavailable';
    sameOriginPost('/api/advisor/images/broken', { subject: img.getAttribute('data-subject') || '', imageId: img.getAttribute('data-image-id') || '' }).catch(function () {});
  }, true);

  /* Tabs: switch panels without reloading, keep ?tab= in the URL so refresh/back keep context. */
  var tabs = document.querySelectorAll('[data-tab]');
  function showTab(id, push) {
    var found = false;
    document.querySelectorAll('[data-panel]').forEach(function (p) {
      var on = p.getAttribute('data-panel') === id;
      p.classList.toggle('on', on);
      if (on) found = true;
    });
    if (!found) return;
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-tab') === id;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var url = new URL(window.location.href);
    url.searchParams.set('tab', id);
    if (push) history.pushState({ tab: id }, '', url.pathname + url.search);
    var form = document.querySelector('.chat-form');
    if (form) form.setAttribute('action', form.getAttribute('action').split('?')[0] + '?tab=' + id);
    initMaps();
  }
  tabs.forEach(function (t) {
    t.addEventListener('click', function (e) {
      e.preventDefault();
      showTab(t.getAttribute('data-tab'), true);
    });
  });
  document.querySelectorAll('[data-tab-link]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      showTab(a.getAttribute('data-tab-link'), true);
      var target = document.querySelector(a.hash);
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    });
  });
  window.addEventListener('popstate', function () {
    showTab(new URL(window.location.href).searchParams.get('tab') || 'overview', false);
  });

  /* Maps (Leaflet + OpenStreetMap), created only when their tab is visible. */
  function initMaps() {
    if (!window.L) return;
    document.querySelectorAll('.panel.on [data-map]').forEach(function (el) {
      if (el.getAttribute('data-ready')) return;
      var data;
      try { data = JSON.parse(el.getAttribute("data-map")); } catch { return; }
      if (!data.points || !data.points.length) return;
      el.setAttribute('data-ready', '1');
      var map = L.map(el, { scrollWheelZoom: false });
      // OpenStreetMap's tile policy needs a Referer; the site sends none by default (same-origin),
      // which made every tile an "Access blocked" image. Send only our origin, for tiles only.
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      var bounds = [];
      data.points.forEach(function (p) {
        var m = L.circleMarker([p.lat, p.lon], { radius: 8, color: '#0a2f3c', weight: 2, fillColor: p.role.indexOf('airport') >= 0 ? '#2563a8' : '#e0603f', fillOpacity: 0.9 }).addTo(map);
        var popup = document.createElement('div');
        var strong = document.createElement('strong');
        strong.textContent = p.name;
        popup.appendChild(strong);
        popup.appendChild(document.createElement('br'));
        popup.appendChild(document.createTextNode(p.role + (p.approximate ? ' (approximate)' : '')));
        m.bindPopup(popup);
        bounds.push([p.lat, p.lon]);
      });
      (data.lines || []).forEach(function (l) {
        L.polyline([[l.fromPt.lat, l.fromPt.lon], [l.toPt.lat, l.toPt.lon]], { color: l.kind === 'flight' ? '#2563a8' : '#e0603f', weight: 2, dashArray: '6 6' }).addTo(map).bindTooltip(l.label);
      });
      map.fitBounds(bounds, { padding: [30, 30] });
    });
  }
  window.addEventListener('load', initMaps);

  /* Print / PDF */
  document.querySelectorAll('[data-print]').forEach(function (b) { b.addEventListener('click', function () { document.body.classList.toggle('print-full', b.getAttribute('data-print') === 'full'); window.print(); }); });

  /* Chat */
  var chat = document.getElementById('chat');
  if (chat) {
    var toggle = chat.querySelector('.chat-toggle');
    var setChat = function (open) {
      chat.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      // Closed, the chat has no button of its own: it opens from "Need help?" (one floating button).
      toggle.textContent = open ? 'Close advisor' : 'Ask your advisor';
    };
    toggle.addEventListener('click', function () { setChat(!chat.classList.contains('open')); });
    if (window.location.hash === '#chat') setChat(true);
    window.addEventListener('hashchange', function () { if (window.location.hash === '#chat') setChat(true); });
    document.querySelectorAll('a[href="#chat"]').forEach(function (a) { a.addEventListener('click', function () { setChat(true); }); });
    var form = chat.querySelector('.chat-form');
    var input = chat.querySelector('#chat-input');
    var log = chat.querySelector('.chat-log');
    function add(cls, text) { var p = document.createElement('p'); p.className = cls; p.textContent = text; log.appendChild(p); log.scrollTop = log.scrollHeight; }
    chat.querySelectorAll('[data-ask]').forEach(function (b) { b.addEventListener('click', function () { input.value = b.getAttribute('data-ask'); input.focus(); }); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = input.value.trim();
      if (!msg) return;
      var tripId = document.querySelector('[data-trip]').getAttribute('data-trip');
      add('me', msg);
      input.value = '';
      var wait = document.createElement('p'); wait.className = 'bot'; wait.textContent = 'Working on it…'; log.appendChild(wait);
      sameOriginPost('/api/advisor/trips/' + encodeURIComponent(tripId) + '/messages', { message: msg })
        .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
        .then(function (res) {
          log.removeChild(wait);
          add('bot', res.ok ? res.body.reply : (res.body.error || 'Something went wrong.'));
          if (res.ok && res.body.change && res.body.change.changes && res.body.change.changes.length) {
            add('bot', 'Refreshing your report…');
            var tab = new URL(window.location.href).searchParams.get('tab') || 'overview';
            setTimeout(function () { window.location.href = window.location.pathname + '?tab=' + tab + '#chat'; }, 900);
          }
        })
        .catch(function () { log.removeChild(wait); add('bot', 'Could not reach the advisor. Please try again.'); });
    });
  }

  /* Budget table: tap a Missing / Estimate label to open its help line (works on phones). */
  document.querySelectorAll('button.bt-info[aria-controls]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var row = document.getElementById(btn.getAttribute('aria-controls'));
      if (!row) return;
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      row.hidden = open;
    });
  });

  /* Budget table: "Found a hotel price?" adds it to the total on this screen only. Nothing is sent. */
  document.querySelectorAll('[data-bt-calc]').forEach(function (box) {
    var input = box.querySelector('input');
    var out = box.querySelector('.bt-calc-out');
    if (!input || !out) return;
    var base = Number(box.getAttribute('data-base'));
    var rate = Number(box.getAttribute('data-rate')) || 0;
    var budgetAttr = box.getAttribute('data-budget');
    var budget = budgetAttr == null ? null : Number(budgetAttr);
    var fmt;
    try { fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: box.getAttribute('data-currency') || 'USD', maximumFractionDigits: 0 }); } catch (err) { void err; fmt = { format: function (n) { return '$' + Math.round(n); } }; }
    input.addEventListener('input', function () {
      var h = Number(input.value);
      if (!input.value || !isFinite(h) || h <= 0) { out.textContent = ''; return; }
      var total = Math.round(base + h * (1 + rate));
      var msg = 'New total for everyone: about ' + fmt.format(total) + (rate ? ' (includes our ' + Math.round(rate * 100) + '% cushion for price changes).' : '.');
      if (budget != null && isFinite(budget)) msg += total <= budget ? ' That is ' + fmt.format(budget - total) + ' under your ' + fmt.format(budget) + ' budget.' : ' That is ' + fmt.format(total - budget) + ' over your ' + fmt.format(budget) + ' budget.';
      out.textContent = msg;
    });
  });
})();
