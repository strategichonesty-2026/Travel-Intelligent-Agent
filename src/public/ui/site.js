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
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (img && img.tagName === 'IMG') photoFailed(img);
  }, true);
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
      if (el.tagName === 'DETAILS' && el.classList.contains('ui-sec')) el.open = true;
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
})();
