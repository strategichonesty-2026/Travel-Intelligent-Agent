/* Product Quality & Test Center: automatic update when a new test run is recorded.
 * Polls the public status endpoint; when the latest run id changes it shows a banner and
 * reloads, re-opening only the rows that were open before the automatic reload. A normal page
 * load always starts with every row collapsed. */
(function () {
  var body = document.body;
  var known = body.getAttribute('data-latest-run') || '';
  var pollMs = Math.max(1000, parseInt(body.getAttribute('data-poll-ms'), 10) || 30000);
  var statusUrl = body.getAttribute('data-status-url');
  var KEY = 'tc-reopen';

  try {
    var saved = sessionStorage.getItem(KEY);
    if (saved) {
      sessionStorage.removeItem(KEY);
      JSON.parse(saved).forEach(function (id) {
        var el = document.getElementById(id);
        if (el && el.tagName === 'DETAILS') el.open = true;
      });
    }
  } catch { /* storage unavailable: rows simply stay collapsed */ }

  // Following a link to a requirement or test case (#REQ-06, #TC-REQ06-001) opens it.
  function openFromHash() {
    var id = decodeURIComponent(window.location.hash.slice(1));
    var el = id && document.getElementById(id);
    while (el) {
      if (el.tagName === 'DETAILS') el.open = true;
      el = el.parentElement;
    }
  }
  window.addEventListener('hashchange', openFromHash);
  openFromHash();

  function check() {
    fetch(statusUrl, { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) {
        if (!s || (s.latestRunId || '') === known) return;
        document.getElementById('update-banner').classList.add('show');
        try {
          var open = Array.prototype.map.call(document.querySelectorAll('details[open]'), function (d) { return d.id; }).filter(Boolean);
          sessionStorage.setItem(KEY, JSON.stringify(open));
        } catch { /* ignore */ }
        setTimeout(function () { window.location.reload(); }, 600);
      })
      .catch(function () { /* offline: try again next tick */ });
  }
  setInterval(check, pollMs);
})();
