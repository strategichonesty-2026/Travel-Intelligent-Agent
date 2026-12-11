const express = require('express');
const campgroundService = require('../services/campgroundService');
const profileService = require('../services/profileService');
const travelProfile = require('../experience/travelProfile');
const { buildDealBoard } = require('../services/dealBoard');
const { getDestinationsByCategory } = require('../domain/destinationDiscovery');
const { paginate } = require('../domain/pagination');
const { searchGetaways } = require('../services/getawayService');
const { STAY_TYPE } = require('../data/getawayStaySources');
const { isValidIsoDate } = require('../domain/tripDates');
const { requireAdmin, requireSameOrigin, isAdmin } = require('../middleware/adminAuth');
const engine = require('../intelligence/engine');
const { getCategory } = require('../intelligence/categories');
const { requestPanel, PANEL_CSS } = require('../views/intelligenceViews');
const advisorCatalog = require('../data/advisorCatalog');
const shell = require('../views/shell');
const views = require('../views/dealDeskViews');

// The deal-desk pages (Discover, Camping, Getaways, the six destinations, Cruise, Profile).
// Since the 2026-12 redesign the HTML comes from src/views/dealDeskViews.js; this file keeps the
// request handling (query parameters, services, sign-in) exactly as before.

// Advisor catalog options shown on the matching tab, so the same researched data is not kept twice.
const ADVISOR_TYPES_BY_TAB = { cruise: ['cruise'], mexico: ['all_inclusive_resort'], florida: ['beach_hotel'] };

function advisorOptionsFor(tabId) {
  const types = ADVISOR_TYPES_BY_TAB[tabId];
  if (!types) return [];
  return advisorCatalog.OPTIONS.filter((o) => types.includes(o.type));
}

const router = express.Router();

const PREFERENCE_OPTIONS = ['camping', 'scenery', 'waterfront', 'hiking', 'swimming', 'fishing', 'warm weather', 'beach', 'mexico', 'relaxation', 'road trip'];

const DEAL_TABLE_PAGE_SIZE = 25;

const TABS = [
  { id: 'discover', label: 'Discover' },
  { id: 'camping', label: 'Camping' },
  { id: 'getaways', label: 'Getaways' },
  { id: 'colorado', label: 'Colorado' },
  { id: 'niagara', label: 'Niagara Falls & Great Lakes' },
  { id: 'mexico', label: 'Mexico' },
  { id: 'socal', label: 'Southern California' },
  { id: 'florida', label: 'Florida' },
  { id: 'southwest', label: 'Arizona & Nevada' },
  { id: 'cruise', label: 'Cruise' },
  { id: 'profile', label: 'Profile' },
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const QUICK_ACTIONS = [
  { label: 'Find Me the Best Deal', filter: 'all' },
  { label: 'Find Camping', filter: 'camping' },
  { label: 'Find a Warm Getaway', filter: 'warm' },
  { label: 'Find a Road Trip', filter: 'roadtrip' },
];


// --- Profile form helpers -------------------------------------------------

const NUMBER_FIELDS = new Set([
  'travelers', 'roomCount', 'foodBudgetPerPersonPerDay',
  'budget.preferred.min', 'budget.preferred.max', 'budget.stretch.max', 'budget.absoluteMax',
  'travelTime.preferred', 'travelTime.stretch.max', 'travelTime.absoluteMax',
  'tripLength.preferred', 'tripLength.stretch.min', 'tripLength.stretch.max', 'tripLength.max',
  'vehicle.mpg', 'vehicle.fuelPricePerGallon', 'flight.maxConnections',
]);
const BOOLEAN_FIELDS = new Set(['budget.stretch.enabled', 'travelTime.stretch.enabled']);

function setDeep(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] = cur[parts[i]] || {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function formToProfilePartial(body) {
  const partial = {};
  for (const [key, raw] of Object.entries(body || {})) {
    if (raw === '' || raw == null) continue;
    let value = raw;
    if (NUMBER_FIELDS.has(key)) {
      value = Number(raw);
      if (Number.isNaN(value)) continue;
    } else if (BOOLEAN_FIELDS.has(key)) {
      value = raw === 'true';
    }
    setDeep(partial, key, value);
  }
  return partial;
}


router.post('/profile', requireSameOrigin, requireAdmin, (req, res, next) => {
  try {
    profileService.updateProfile(formToProfilePartial(req.body));
    res.redirect('/?tab=profile&saved=1');
  } catch (err) {
    next(err);
  }
});


// identify first: a signed-in customer's own home airport and ZIP drive the carried request below.
router.get('/', (req, res, next) => require('./advisor').identify(req, res, next), async (req, res, next) => {
  try {
    const activeTab = TABS.some((t) => t.id === req.query.tab) ? req.query.tab : 'discover';
    const rawStartDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
    // Phase 1A: an invalid date is ignored (with a visible note) instead of silently producing
    // results for a made-up month.
    const startDate = isValidIsoDate(rawStartDate) ? rawStartDate : '';
    const invalidDateNote = rawStartDate && !startDate
      ? `<p class="flags ui-notice warn">"${esc(rawStartDate)}" is not a valid date, so the default dates are shown instead.</p>`
      : '';
    const selectedPrefs = Array.isArray(req.query.preferences)
      ? req.query.preferences
      : typeof req.query.preferences === 'string' && req.query.preferences
        ? req.query.preferences.split(',').map((p) => p.trim()).filter(Boolean)
        : [];
    const filter = ['all', 'camping', 'warm', 'roadtrip'].includes(req.query.filter) ? req.query.filter : 'all';
    const sort = ['value', 'cost', 'travelTime'].includes(req.query.sort) ? req.query.sort : 'value';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';
    const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const includeExcluded = req.query.showExcluded === '1';

    const profile = profileService.getProfile();

    // Unified Advisor: a request carried from the homepage (?q=) is understood by the shared
    // engine and researched with this tab's existing service; the tab itself is unchanged below.
    const carriedRequest = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 2000) : '';
    let requestSection = '';
    let carried = null;
    if (carriedRequest && getCategory(activeTab)) {
      carried = await engine.run(carriedRequest, {
        today: req.app?.locals?.advisorToday || new Date(),
        // A signed-in customer's own home airport and ZIP, not the site default (drive times start from there).
        homeProfile: req.user ? travelProfile.homeProfileFor(req.user.id, profile) : profile,
        fetchImpl: req.app?.locals?.advisorFetch || fetch,
        dataMode: req.app?.locals?.advisorFetch ? 'MOCKED' : 'LIVE',
        categoryOverride: activeTab,
      });
      const style = ['ski', 'scenery', 'both'].includes(req.query.style) ? req.query.style : '';
      const cabin = ['inside', 'oceanview', 'balcony'].includes(req.query.cabin) ? req.query.cabin : '';
      const port = ['galveston', 'miami', 'port-canaveral', 'any'].includes(req.query.port) ? req.query.port : '';
      requestSection = requestPanel(carried, { saveAction: '/advisor/trips/from-category', style, cabin, port, today: req.app?.locals?.advisorToday || new Date() });
    }

    function tabHref(tabId) {
      const params = new URLSearchParams();
      params.set('tab', tabId);
      if (startDate) params.set('startDate', startDate);
      for (const p of selectedPrefs) params.append('preferences', p);
      return `?${params.toString()}`;
    }

    function quickActionHref(qFilter) {
      const params = new URLSearchParams();
      params.set('tab', 'discover');
      params.set('filter', qFilter);
      if (startDate) params.set('startDate', startDate);
      return `?${params.toString()}`;
    }

    function sortHref(key) {
      const nextDir = sort === key && dir === 'desc' ? 'asc' : 'desc';
      const params = new URLSearchParams();
      params.set('tab', 'discover');
      params.set('filter', filter);
      params.set('sort', key);
      params.set('dir', nextDir);
      // Changing sort order restarts at page 1 — the "25th cheapest" isn't the same row as the
      // "25th best value", so keeping the old page number would silently jump to a different set.
      if (startDate) params.set('startDate', startDate);
      if (includeExcluded) params.set('showExcluded', '1');
      for (const p of selectedPrefs) params.append('preferences', p);
      return `?${params.toString()}`;
    }

    function pageHref(p) {
      const params = new URLSearchParams();
      params.set('tab', 'discover');
      params.set('filter', filter);
      params.set('sort', sort);
      params.set('dir', dir);
      params.set('page', String(p));
      if (startDate) params.set('startDate', startDate);
      if (includeExcluded) params.set('showExcluded', '1');
      for (const pref of selectedPrefs) params.append('preferences', pref);
      return `?${params.toString()}`;
    }

    function toggleExcludedHref() {
      const params = new URLSearchParams();
      params.set('tab', 'discover');
      params.set('filter', filter);
      params.set('sort', sort);
      params.set('dir', dir);
      if (startDate) params.set('startDate', startDate);
      if (!includeExcluded) params.set('showExcluded', '1');
      for (const p of selectedPrefs) params.append('preferences', p);
      return `?${params.toString()}`;
    }

    let body = '';

    if (activeTab === 'camping' && (carried?.understanding.profile.preferences?.regions || []).length) {
      // A camping request for a named region (e.g. the North Shore): the saved "Waterfront camping
      // near home" list is about other places, so it is not shown under the answer (owner report
      // 2026-12-07). One link keeps it reachable.
      body = '<div class="ui-page"><p class="sub ui-muted">Looking for your saved favourite campgrounds near home? <a href="/?tab=camping">Open the Camping page</a>.</p></div>';
    } else if (activeTab === 'camping') {
      const favorites = campgroundService.listFavorites();
      const discoveries = campgroundService.listSimilarDiscoveries();
      const qualified = campgroundService.getQualifiedFavorites();
      const ranked = campgroundService.rankFavoritesByValue(qualified);

      const allForBooking = [...favorites, ...discoveries];
      const bookingResults = await Promise.all(allForBooking.map((c) => campgroundService.buildBookingInfo(c)));
      const bookingById = Object.fromEntries(allForBooking.map((c, i) => [c.id, bookingResults[i]]));

      const rankedIds = new Set(ranked.map((c) => c.id));
      const rest = favorites.filter((c) => !rankedIds.has(c.id));

      body = views.campingPage({ favorites, discoveries, qualified, ranked, rest, bookingById, admin: isAdmin(req) });
    } else if (activeTab === 'discover') {
      const rows = await buildDealBoard({ profile, startDate: startDate || undefined, preferences: selectedPrefs, filter, sort, dir, includeExcluded });
      const excludedCount = rows.excludedCount || 0;
      const datesAdjustedNote = rows.datesAdjusted
        ? `<p class="sub">Dates adjusted to your ${esc(profile.flight.outboundDay)}–${esc(profile.flight.returnDay)} trip pattern: ${esc(rows.tripDates.startDate)} → ${esc(rows.tripDates.endDate)} (${rows.tripDates.nights} nights). Change the pattern on the Profile tab.</p>`
        : '';

      const totalRows = rows.length;
      const { page, totalPages, startIndex, endIndex, pageStart, pageEnd } = paginate(totalRows, requestedPage, DEAL_TABLE_PAGE_SIZE);
      const pageRows = rows.slice(startIndex, endIndex);

      body = views.discoverPage({
        profile, filter, sort, dir, startDate, selectedPrefs, pageRows, excludedCount, includeExcluded, invalidDateNote, datesAdjustedNote,
        // Sections start closed; once the person has searched, sorted or paged, the results open.
        resultsOpen: ['filter', 'sort', 'dir', 'page', 'showExcluded', 'startDate', 'preferences'].some((k) => req.query[k] !== undefined),
        pager: { page, totalPages, totalRows, pageStart, pageEnd, pageHref },
        quickActions: QUICK_ACTIONS.map((a) => ({ ...a, href: quickActionHref(a.filter) })),
        preferenceOptions: PREFERENCE_OPTIONS,
        href: { sortHref, toggleExcludedHref },
      });
    } else if (activeTab === 'getaways') {
      const carriedProfile = carried?.understanding.profile;
      const locationQuery = typeof req.query.locationQuery === 'string' ? req.query.locationQuery.trim() : (carried?.results[0]?.queryUsed || '');
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
      const maxDriveHoursRaw = req.query.maxDriveHours !== undefined ? Number(req.query.maxDriveHours) : (carriedProfile?.constraints?.maxDriveMinutes || 0) / 60;
      const maxDriveHours = Number.isFinite(maxDriveHoursRaw) && maxDriveHoursRaw > 0 ? maxDriveHoursRaw : null;
      const selectedStayTypes = Array.isArray(req.query.stayTypes)
        ? req.query.stayTypes.filter((t) => Object.values(STAY_TYPE).includes(t))
        : typeof req.query.stayTypes === 'string' && Object.values(STAY_TYPE).includes(req.query.stayTypes)
          ? [req.query.stayTypes]
          : [];
      const hasSearched = Boolean(startDate);

      let candidates = [];
      let comboStatus = null;
      if (hasSearched) {
        const result = await searchGetaways({
          startDate,
          endDate: endDate || undefined,
          locationQuery: locationQuery || undefined,
          stayTypes: selectedStayTypes.length > 0 ? selectedStayTypes : undefined,
          maxDriveHours: maxDriveHours || undefined,
        });
        candidates = result.candidates;
        comboStatus = result.comboStatus;
      }

      body = views.getawaysPage({ startDate, endDate, locationQuery, maxDriveHours, selectedStayTypes, hasSearched, candidates, comboStatus });
    } else if (activeTab === 'cruise') {
      // With a request above, the older researched list (other months and lengths) is left out:
      // the request panel shows only matching sailings (owner report 2026-12-07).
      body = views.cruisePage({ options: carried ? [] : advisorOptionsFor('cruise'), researchedAt: advisorCatalog.RESEARCHED_AT, request: carried ? carried.understanding.request : '' });
    } else if (activeTab === 'profile') {
      // Phase 1A: editing needs the admin password. With none configured, the form isn't shown
      // at all (fail closed); otherwise the browser's sign-in box appears before the form.
      if (!process.env.ADMIN_PASSWORD) {
        body = views.profilePage({ profile, state: 'off' });
      } else if (!isAdmin(req)) {
        res.set('WWW-Authenticate', 'Basic realm="Lets Go Somewhere", charset="UTF-8"');
        return res.status(401).send('Sign-in required to view and edit the profile.');
      } else {
        body = views.profilePage({ profile, saved: req.query.saved === '1', state: 'edit' });
      }
    } else {
      const items = getDestinationsByCategory(activeTab, startDate || todayIso());
      body = views.destinationPage({
        tabId: activeTab,
        label: TABS.find((t) => t.id === activeTab).label,
        items,
        startDate: startDate || todayIso(),
        selectedPrefs,
        advisorOptions: advisorOptionsFor(activeTab),
        researchedAt: advisorCatalog.RESEARCHED_AT,
        discoverHref: tabHref('discover'),
      });
    }

    // A request carried from the homepage (?q=) is answered first, above the page itself.
    const carriedBlock = requestSection ? `<div class="ui-page carried-request">${requestSection}</div>` : '';

    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(shell.pageDocument({
      title: TABS.find((t) => t.id === activeTab).label,
      headExtra: `<style>${views.PAGE_CSS}${PANEL_CSS}</style>`,
      bodyClass: `page-${activeTab}`,
      header: { active: activeTab, hrefFor: tabHref },
      body: `${carriedBlock}${body}`,
    }));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
