/* Travel Intelligence Agent: shared page behavior for the redesigned pages. No framework.
   Everything still works without JavaScript: the menu links wrap, the destination menu is a
   native <details>, photos keep their labeled fallback, filters simply show every card. */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('js');
  root.classList.remove('no-js');

  /* Mobile menu */
  var header = document.querySelector('.site-header');
  var toggle = document.querySelector('.sh-toggle');
  if (header && toggle) {
    toggle.addEventListener('click', function () {
      var open = header.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  /* Destinations menu and the name / research base panel: close on outside click or Escape */
  var menus = document.querySelectorAll('.sh-dd, .sh-who');
  document.addEventListener('click', function (e) {
    menus.forEach(function (d) { if (d.open && !d.contains(e.target)) d.open = false; });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    menus.forEach(function (d) {
      if (d.open) { d.open = false; var s = d.querySelector('summary'); if (s) s.focus(); }
    });
    if (header && header.classList.contains('is-open')) {
      header.classList.remove('is-open');
      if (toggle) { toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
    }
  });

  /* Photos that fail to load: show the designed fallback, keep the label honest */
  function photoFailed(img) {
    var media = img.closest('.ui-media, .page-hero-media');
    if (!media || media.classList.contains('broken')) return;
    media.classList.add('broken');
    // Hide the failed image itself too (CSS already hides it), so no broken image stays in the page
    // for screen readers or checks (root cause of the intermittent TC-REQ21-018 failure on My Trips).
    img.hidden = true;
    if (media.classList.contains('page-hero-media')) {
      var hero = media.closest('.page-hero');
      if (hero) hero.classList.add('no-photo');
      media.remove();
      return;
    }
    var theme = media.getAttribute('data-fallback-theme');
    if (theme) media.classList.add(theme);
    var label = media.querySelector('.ui-media-label');
    if (label) label.textContent = 'Photo unavailable';
    var cap = media.querySelector('figcaption');
    if (cap) cap.remove();
  }
  // Trip tiles (My Trips, Pick up where you left off) had no fallback, so a failed trip photo
  // stayed a broken image (root cause of the intermittent TC-REQ21-018 failure). Swap it for the
  // same plain placeholder a trip without a photo gets.
  function tileFailed(img) {
    var ph = document.createElement('div');
    ph.className = 'tile-ph';
    ph.setAttribute('aria-hidden', 'true');
    img.replaceWith(ph);
  }
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG') return;
    if (img.closest('.trip-tile')) return tileFailed(img);
    photoFailed(img);
  }, true);
  document.querySelectorAll('.trip-tile img').forEach(function (img) {
    if (img.complete && img.naturalWidth === 0 && img.currentSrc) tileFailed(img);
  });
  // Photos that already failed before this script ran (the script is deferred).
  document.querySelectorAll('.ui-media img, .page-hero-media img').forEach(function (img) {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('loading') !== 'lazy') photoFailed(img);
  });

  /* Forms that run a search show a loading line while the next page is prepared */
  document.querySelectorAll('form[data-loading]').forEach(function (form) {
    form.addEventListener('submit', function () {
      form.classList.add('is-loading');
      var btn = form.querySelector('button[type="submit"]');
      if (btn) btn.setAttribute('aria-busy', 'true');
    });
  });

  /* In-page card filter (Camping): works only on cards already on the page */
  document.querySelectorAll('[data-filter-panel]').forEach(function (panel) {
    var scope = document.querySelector(panel.getAttribute('data-filter-panel')) || document;
    var items = scope.querySelectorAll('[data-filter-item]');
    var text = panel.querySelector('[data-filter="text"]');
    var checks = panel.querySelectorAll('input[type="checkbox"][data-filter]');
    var count = panel.querySelector('[data-filter-count]');
    function apply() {
      var needle = text ? text.value.trim().toLowerCase() : '';
      var filtering = Boolean(needle) || Array.prototype.some.call(checks, function (c) { return c.checked; });
      var shown = 0;
      items.forEach(function (it) {
        var ok = !needle || (it.getAttribute('data-name') || '').toLowerCase().indexOf(needle) !== -1;
        checks.forEach(function (c) {
          if (c.checked && it.getAttribute('data-' + c.getAttribute('data-filter')) !== 'yes') ok = false;
        });
        it.hidden = !ok;
        if (ok) shown += 1;
      });
      scope.querySelectorAll('[data-filter-group]').forEach(function (g) {
        var any = g.querySelector('[data-filter-item]:not([hidden])');
        var empty = g.querySelector('[data-filter-empty]');
        if (empty) empty.hidden = Boolean(any);
        // While a filter is on, open the groups that still have matches so results are visible.
        if (filtering && g.tagName === 'DETAILS' && any) g.open = true;
      });
      if (count) count.textContent = shown + ' of ' + items.length + ' shown';
    }
    if (text) text.addEventListener('input', apply);
    checks.forEach(function (c) { c.addEventListener('change', apply); });
    var reset = panel.querySelector('[data-filter-reset]');
    if (reset) reset.addEventListener('click', function () {
      if (text) text.value = '';
      checks.forEach(function (c) { c.checked = false; });
      apply();
    });
    panel.hidden = false;
    var holder = panel.closest('[data-filter-section]');
    if (holder) holder.hidden = false;
    apply();
  });

  /* "Open all / close all" buttons for long lists of expandable rows */
  document.querySelectorAll('[data-expand-all]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var scope = document.querySelector(btn.getAttribute('data-expand-all'));
      if (!scope) return;
      var list = scope.querySelectorAll('details');
      var anyClosed = Array.prototype.some.call(list, function (d) { return !d.open; });
      list.forEach(function (d) { d.open = anyClosed; });
      btn.textContent = anyClosed ? 'Close all' : 'Open all';
    });
  });
  /* Collapsible page sections: "Open all" / "Close all" */
  document.querySelectorAll('[data-sections]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var scope = document.querySelector(btn.getAttribute('data-sections')) || document;
      var open = btn.getAttribute('data-sections-open') === '1';
      scope.querySelectorAll('details.ui-sec').forEach(function (d) { if (!d.hidden) d.open = open; });
    });
  });

  /* A link to something inside a closed section (#ideas, #ranked) opens that section first */
  function openTarget(id) {
    var el = id && document.getElementById(id);
    while (el && el !== document.body) {
      if (el.tagName === 'DETAILS' && (el.classList.contains('ui-sec') || el.classList.contains('lgs-fold'))) el.open = true;
      el = el.parentElement;
    }
  }
  function openFromHash() {
    try { openTarget(decodeURIComponent(window.location.hash.slice(1))); } catch { /* bad hash */ }
  }
  window.addEventListener('hashchange', openFromHash);
  openFromHash();
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (a) openTarget(decodeURIComponent(a.getAttribute('href').slice(1)));
  });

  /* "Need a hand?" helper. Answers come from the site's own help text (POST /api/help/ask).
     If that request fails, the helper says so and links to the Help page instead. */
  var launch = document.querySelector('[data-help-toggle]');
  var panel = document.getElementById('help-panel');
  if (launch && panel) {
    var log = panel.querySelector('[data-help-log]');
    var form = panel.querySelector('[data-help-form]');
    var input = document.getElementById('help-input');
    var setOpen = function (open) {
      panel.hidden = !open;
      launch.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.documentElement.classList.toggle('help-open', open);
      if (open && input) input.focus();
      if (!open) launch.focus();
    };
    var add = function (cls, text, links) {
      var p = document.createElement('div');
      p.className = 'help-msg ' + cls;
      p.textContent = text;
      (links || []).forEach(function (l) {
        if (typeof l.href !== 'string' || l.href.charAt(0) !== '/') return; // site pages only
        var a = document.createElement('a');
        a.className = 'help-link';
        a.href = l.href;
        a.textContent = l.label + ' →';
        p.appendChild(document.createElement('br'));
        p.appendChild(a);
      });
      log.appendChild(p);
      log.scrollTop = log.scrollHeight;
    };
    var ask = function (q) {
      q = String(q || '').trim();
      if (!q) return;
      add('me', q);
      fetch('/api/help/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ question: q, path: window.location.pathname }) })
        .then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.json(); })
        .then(function (d) {
          add('bot', d.answer + (d.pageTip ? '\n\n' + d.pageTip : ''), d.links);
        })
        .catch(function () {
          add('bot', 'Sorry, I could not answer just now. The Help page has short answers to common questions.', [{ href: '/help', label: 'Open Help' }]);
        });
    };
    launch.addEventListener('click', function (e) { e.preventDefault(); setOpen(panel.hidden); });
    panel.querySelector('[data-help-close]').addEventListener('click', function () { setOpen(false); });
    // "Talk to my Travel Advisor": on a trip page open that trip's chat; elsewhere the link opens
    // the most recent trip's chat (or Discover when there is no trip yet).
    var advisorLink = panel.querySelector('[data-open-advisor]');
    var chatBox = document.getElementById('chat');
    if (advisorLink && chatBox) {
      advisorLink.addEventListener('click', function (e) {
        e.preventDefault();
        panel.hidden = true;
        launch.setAttribute('aria-expanded', 'false');
        document.documentElement.classList.remove('help-open');
        var t = chatBox.querySelector('.chat-toggle');
        if (!chatBox.classList.contains('open') && t) t.click();
        var ci = document.getElementById('chat-input');
        if (ci) ci.focus();
      });
    }
    var siteLink = panel.querySelector('[data-help-site]');
    if (siteLink) siteLink.addEventListener('click', function (e) { e.preventDefault(); if (input) input.focus(); });
    panel.querySelectorAll('[data-help-q]').forEach(function (b) { b.addEventListener('click', function () { ask(b.getAttribute('data-help-q')); }); });
    form.addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); input.value = ''; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) setOpen(false); });
  }

  /* Discover keeps what the visitor typed (this device only) so they can carry on later (2026-12-05). */
  var req = document.getElementById('request');
  var DRAFT = 'lgs-draft';
  var store = null;
  try { store = window.localStorage; } catch { store = null; }
  if (req && store) {
    if (!req.value) { var kept = store.getItem(DRAFT); if (kept) req.value = kept; }
    req.addEventListener('input', function () { try { if (req.value) store.setItem(DRAFT, req.value.slice(0, 2000)); else store.removeItem(DRAFT); } catch { /* storage full or off */ } });
  }

  /* Private beta: visitors can look around Discover, but planning asks them to register first. */
  var gateRoot = document.querySelector('[data-beta-gate]');
  if (gateRoot) {
    var gateMsg = gateRoot.querySelector('[data-gate-msg]');
    var showGate = function () {
      if (!gateMsg) return;
      gateMsg.hidden = false;
      var btn = gateMsg.querySelector('[data-register]');
      if (btn && btn.focus) btn.focus({ preventScroll: true });
      gateMsg.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    if (req) {
      req.addEventListener('focus', function () { if (gateMsg) gateMsg.hidden = false; });
    }
    gateRoot.querySelectorAll('form[action="/plan"]').forEach(function (f) {
      f.addEventListener('submit', function (e) { e.preventDefault(); showGate(); });
    });
  } else if (req && store) {
    /* Once a trip request is sent, the kept draft is no longer needed. */
    var composer = req.form;
    if (composer) composer.addEventListener('submit', function () { try { store.removeItem(DRAFT); } catch { /* ignore */ } });
  }

  /* Planning Desk: copy an invitation link; confirm before revoking or resetting a tester. */
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var src = b.parentNode.querySelector('[data-copy-src]');
      if (!src) return;
      src.select();
      var done = function () { b.textContent = 'Copied'; };
      var nav = window.navigator;
      if (nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(src.value).then(done, function () { document.execCommand('copy'); done(); });
      else { document.execCommand('copy'); done(); }
    });
  });
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) { if (!window.confirm(f.getAttribute('data-confirm'))) e.preventDefault(); });
  });

  /* Budget table (Advisor report and Colorado page): tap a Missing / Estimate label to open its help
     line (works on phones). Bound once here for every page; advisor.js no longer binds it. */
  document.querySelectorAll('button.bt-info[aria-controls]').forEach(function (btn) {
    if (btn.getAttribute('data-bt-bound')) return;
    btn.setAttribute('data-bt-bound', '1');
    btn.addEventListener('click', function () {
      var row = document.getElementById(btn.getAttribute('aria-controls'));
      if (!row) return;
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      row.hidden = open;
    });
  });

  /* "Working on it" (owner test 2026-12-10): planning takes a few seconds. Show a clear message, block
     second clicks that could mess up the search, and bring the answer into view when the page loads. */
  (function () {
    var busyForms = 'form[action="/plan"], form[action="/plan/step"], form[action="/plan/guided"], form.lgs-composer';
    var overlay = null;
    function showBusy() {
      if (overlay) return;
      overlay = document.createElement('div');
      overlay.className = 'lgs-busy';
      overlay.setAttribute('role', 'status');
      overlay.setAttribute('aria-live', 'polite');
      overlay.innerHTML = '<div class="lgs-busy-card"><span class="lgs-busy-spin" aria-hidden="true"></span><strong>Working on it&hellip;</strong><span>Finding your best options. This takes a few seconds, so please stay on this page.</span></div>';
      document.body.appendChild(overlay);
    }
    document.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f || !f.matches || !f.matches(busyForms)) return;
      if (f.classList.contains('lgs-signup-composer')) return;
      if (overlay) { e.preventDefault(); return; }
      setTimeout(showBusy, 0);
    });
    window.addEventListener('pageshow', function () { if (overlay) { overlay.remove(); overlay = null; } });
    var target = document.getElementById('intake') || document.getElementById('guided');
    if (target && target.scrollIntoView) {
      setTimeout(function () { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 150);
    }
  })();

  /* Home ZIP helper (owner request 2026-12-10): type a ZIP, see the city and the nearest airport, and fill
     the airport box if it is empty. Helps on a phone, where a wrong digit is easy to make. */
  (function () {
    var zips = document.querySelectorAll('input[name="homeZip"]');
    zips.forEach(function (zip) {
      var form = zip.form;
      var airport = form && form.querySelector('input[name="homeAirport"]');
      var hint = document.createElement('p');
      hint.className = 'lgs-geo-hint ui-tiny';
      hint.setAttribute('aria-live', 'polite');
      zip.insertAdjacentElement('afterend', hint);
      var last = '';
      function look() {
        var v = zip.value.trim();
        if (!/^\d{5}$/.test(v)) { hint.textContent = ''; last = ''; return; }
        if (v === last) return;
        last = v;
        fetch('/api/geo/zip/' + v).then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); }).then(function (x) {
          if (x.s === 200 && x.j.ok) {
            var a = x.j.airports[0];
            hint.textContent = 'That is ' + x.j.city + ', ' + x.j.state + (a ? '. Nearest airport: ' + a.code + ' (' + a.city + ').' : '.');
            hint.classList.remove('is-bad');
            if (airport && !airport.value.trim() && a) airport.value = a.code;
          } else {
            hint.textContent = 'I could not find that ZIP. Please check the digits.';
            hint.classList.add('is-bad');
          }
        }).catch(function () { hint.textContent = ''; });
      }
      zip.addEventListener('input', look);
      zip.addEventListener('blur', look);
      look();
    });
  })();

  /* Trip pages: show /trip/<trip-name> in the address bar instead of the long code (also used in a printout's footer). */
  (function () {
    var m = document.querySelector('[data-trip-slug]');
    if (!m || !window.history || !history.replaceState) return;
    var slug = m.getAttribute('data-trip-slug');
    if (/^[a-z0-9-]+$/.test(slug)) history.replaceState(null, '', '/trip/' + slug + window.location.search + window.location.hash);
  })();
})();
