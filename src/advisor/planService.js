/**
 * Orchestrates one advisor run: profile → research → costs → ranking → itineraries → report.
 * The report is plain JSON so it can be saved, shared, exported and re-ranked later without
 * repeating provider calls.
 */

const { research } = require('./researchPlanner');
const { rank } = require('./ranking');
const { buildItinerary, buildMap } = require('./itinerary');
const { describeProfile, clarificationQuestions } = require('./tripProfile');
const { applyQuotes, targetsFor } = require('./quotes');

function collectSources(results) {
  const seen = new Map();
  const add = (url, label, kind) => {
    if (!url || seen.has(url)) return;
    seen.set(url, { url, label, kind });
  };
  for (const r of results) {
    const o = r.option;
    for (const a of o.accommodationOptions) add(a.price?.sourceUrl, `${o.shortName}: ${a.label} price (${a.price?.provider})`, 'price');
    for (const f of o.feeObservations || []) add(f.sourceUrl, `${o.shortName}: ${f.label} (${f.provider})`, 'fee');
    add(o.sailingSource?.url, `${o.shortName}: sailing dates`, 'schedule');
    add(o.portsSource?.url, `${o.shortName}: ports of call`, 'schedule');
    for (const f of o.food || []) add(f.sourceUrl, `${o.shortName}: dining`, 'food');
    for (const b of o.bookingLinks || []) add(b.url, `${o.shortName}: ${b.label}`, 'booking');
    for (const a of r.advisories || []) add(a.url, `US State Dept travel advisory: ${a.country}`, 'safety');
    if (r.documents?.url) add(r.documents.url, 'Travel documents guidance', 'documents');
    if (r.climate?.source?.url) add(r.climate.source.url, r.climate.source.provider, 'weather');
    for (const img of r.images?.images || []) add(img.sourcePage, `Photo: ${img.subjectName} — ${img.attribution} (${img.license})`, 'image');
  }
  return [...seen.values()];
}

/** Ranks + derives everything that depends on the profile but not on provider calls. */
function assemble(profile, rawResearch, { priceSensitive = false, quotes = [] } = {}) {
  // Quotes the customer entered are applied to a copy; the stored research is never changed.
  const researchResult = applyQuotes(rawResearch, quotes);
  const ranking = rank(researchResult.results, profile, { priceSensitive });
  const options = researchResult.results.map((r) => {
    const scored = ranking.ranked.find((x) => x.optionId === r.option.id);
    return {
      id: r.option.id,
      type: r.option.type,
      name: r.option.name,
      shortName: r.option.shortName,
      operator: r.option.operator,
      rank: scored.rank,
      score: scored.score,
      factors: scored.factors,
      badges: ranking.badges[r.option.id] || [],
      dates: r.dates,
      destinationMatch: r.destinationMatch,
      images: r.images,
      climate: r.climate,
      flight: { status: r.flight.status, note: r.flight.note, observation: r.flight.observation },
      activities: r.activities || [],
      providerChecks: r.providerChecks || [],
      quoteTargets: targetsFor(r.option),
      advisories: r.advisories,
      documents: r.documents,
      regions: r.option.regions || [],
      highlights: r.option.highlights,
      limitations: r.option.limitations,
      included: r.option.included,
      excluded: r.option.excluded,
      food: r.option.food,
      beach: r.option.beach,
      bookingLinks: r.option.bookingLinks,
      portsOfCall: r.option.portsOfCall || [],
      recommendedAccommodationId: scored.accommodationId,
      accommodation: r.option.accommodationOptions.map((a) => ({ id: a.id, label: a.label, tags: a.tags, cost: scored.costsById[a.id] })),
      cost: scored.cost,
      foodMatch: scored.food,
      itinerary: buildItinerary(r, profile),
      map: buildMap(r, profile),
    };
  }).sort((a, b) => a.rank - b.rank);
  // Cruises are never dropped silently (Customer Test 1, finding 2): the report says whether they
  // were considered, and lists each kind of cruise evidence separately.
  const categoryIds = researchResult.categories.map((c) => c.id || c);
  const cruiseConsidered = categoryIds.includes('cruise');
  const cruiseOptions = options.filter((o) => o.type === 'cruise');
  const TYPE = { all_inclusive_resort: 'all-inclusive resorts', beach_hotel: 'beach hotels', cruise: 'cruises' };
  const cruiseNote = !cruiseConsidered
    ? `Cruises were not compared because you asked for ${categoryIds.map((c) => TYPE[c] || c).join(' and ')}. To compare one, open My Trip, choose "Change trip details" and tick Cruise, or add a cruise quote under Advisor Quotes.`
    : cruiseOptions.length ? null : `Cruises were considered, but none of the researched sailings fits this trip${(researchResult.excluded || []).some((e) => /cruise/i.test(e.name || '')) ? ' (see Research & Sources for why)' : ''}. Live cruise inventory is not connected; you can add a cruise quote from a travel advisor to compare it.`;
  const cruiseEvidence = cruiseConsidered ? {
    live: 'Live cruise inventory: not connected (cruise booking systems are only open to travel agencies). No cruise price is shown as live.',
    advertised: cruiseOptions.map((o) => {
      const line = o.cost.lines.find((l) => l.key === 'accommodation');
      return { optionId: o.id, name: o.shortName, cabin: o.cost.accommodationLabel, status: line?.status || 'UNVERIFIED', amount: line?.total ?? null, provider: line?.evidence?.provider || null, sourceUrl: line?.evidence?.sourceUrl || null, observedAt: line?.evidence?.observedAt || null, customerQuote: Boolean(line?.evidence?.customerQuote) };
    }),
    quotes: quotes.filter((q) => cruiseOptions.some((o) => o.id === q.optionId)).length,
  } : null;
  const report = {
    profile,
    summary: describeProfile(profile),
    cruiseNote,
    cruiseEvidence,
    questions: clarificationQuestions(profile),
    categories: researchResult.categories,
    categoryReasons: researchResult.reasons,
    excluded: researchResult.excluded,
    providers: researchResult.providers,
    options,
    recommendation: ranking.recommendation,
    weights: ranking.weights,
    factorLabels: ranking.factorLabels,
    rankingPolicy: ranking.rankingPolicy,
    sources: collectSources(researchResult.results),
    quotes: quotes.map((q, i) => ({ ...q, index: i })),
    generatedAt: new Date().toISOString(),
  };
  report.choices = buildChoices(report, profile, researchResult);
  return report;
}

async function buildReport(profile, { fetchImpl = fetch, priceSensitive = false } = {}) {
  const researchResult = await research(profile, { fetchImpl });
  return { report: assemble(profile, researchResult, { priceSensitive }), research: researchResult };
}

const { buildChoices } = require('./choices');

module.exports = { buildReport, assemble, collectSources };
