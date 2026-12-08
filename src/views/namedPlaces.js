/**
 * A place the customer named that the app has no researched hotels or prices for (beta test
 * 2026-12-07, T06/T07: "Puerto Vallarta" showed only Cancún hotels, with no word about it).
 * The page now says so plainly, gives search links for the named place, and labels the
 * researched options as "for comparison". View only: research and ranking are unchanged.
 */

const PLACES = {
  puerto_vallarta: { name: 'Puerto Vallarta', full: 'Puerto Vallarta, Mexico', airport: 'PVR', words: /vallarta/i },
  cozumel: { name: 'Cozumel', full: 'Cozumel, Mexico', airport: 'CZM', words: /cozumel/i },
  riviera_maya: { name: 'the Riviera Maya', full: 'Riviera Maya, Mexico', airport: 'CUN', words: /riviera maya|playa del carmen|tulum/i },
  punta_cana: { name: 'Punta Cana', full: 'Punta Cana, Dominican Republic', airport: 'PUJ', words: /punta cana/i },
  jamaica: { name: 'Jamaica', full: 'Montego Bay, Jamaica', airport: 'MBJ', words: /jamaica|montego/i },
  aruba: { name: 'Aruba', full: 'Aruba', airport: 'AUA', words: /aruba/i },
  puerto_rico: { name: 'Puerto Rico', full: 'San Juan, Puerto Rico', airport: 'SJU', words: /puerto rico|san juan/i },
  hawaii: { name: 'Hawaii', full: 'Honolulu, Hawaii', airport: 'HNL', words: /hawai/i },
};

/** Named places with no researched option among `items`. Returns [{ id, name, flightsUrl, hotelsUrl }]. */
function unresearchedNamedPlaces(profile, items = []) {
  const named = profile?.preferences?.destinations || [];
  const from = profile?.origin?.airport || null;
  const text = items.map((i) => `${i.name || ''} ${i.shortName || ''}`).join(' | ');
  return named.filter((id) => PLACES[id] && !PLACES[id].words.test(text)).map((id) => {
    const p = PLACES[id];
    return {
      id,
      name: p.name,
      flightsUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights${from ? ` from ${from}` : ''} to ${p.airport}`)}`,
      hotelsUrl: `https://www.google.com/travel/hotels/${encodeURIComponent(p.full)}`,
    };
  });
}

function unresearchedHtml(profile, items, esc) {
  const missing = unresearchedNamedPlaces(profile, items);
  if (!missing.length) return '';
  const names = missing.map((m) => m.name).join(' and ');
  const shown = [...new Set(items.slice(0, 3).map((i) => String(i.name || '').split(/[,—(]/)[0].trim()).filter(Boolean))].join(', ');
  return `<div class="named-missing" role="note"><p><strong>You asked for ${esc(names)}.</strong> I don't have researched hotels or prices there yet, so I won't guess or swap it for another place. Check it yourself here (search pages, not prices I checked):</p>
  <ul>${missing.map((m) => `<li><strong>${esc(m.name)}</strong>: <a href="${esc(m.flightsUrl)}" target="_blank" rel="noopener">Flights ↗</a> <a href="${esc(m.hotelsUrl)}" target="_blank" rel="noopener">Hotels ↗</a></li>`).join('')}</ul>
  ${shown ? `<p class="small">The researched options below (${esc(shown)}) are shown only for comparison.</p>` : ''}</div>`;
}

const NAMED_CSS = '.named-missing{border:1px solid #f0c36d;background:#fff8e6;border-radius:10px;padding:.8rem 1rem;margin:.8rem 0}.named-missing ul{margin:.3rem 0 .3rem 1.2rem}.named-missing a{margin-right:.6rem}';

module.exports = { unresearchedNamedPlaces, unresearchedHtml, NAMED_CSS, PLACES };
