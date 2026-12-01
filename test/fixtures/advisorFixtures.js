/**
 * TEST FIXTURES — controlled, clearly labeled stand-ins for external providers, used only by the
 * advisor tests. None of these values are shown to customers or used as real prices.
 *
 * - BENCHMARK_REQUEST: the Product Owner's January 2027 MSP scenario (spec section 16).
 * - commonsCategoryResponse(): shape of a Wikimedia Commons API reply (formatversion=2).
 * - fakeFetch(): routes provider URLs to fixtures (Commons, Open-Meteo archive + marine) or fails.
 */

const BENCHMARK_REQUEST = 'We are two adults from Minneapolis. We want a warm vacation in January 2027. Our maximum total budget is $2,000. We like spicy food, beaches and relaxation. We prefer ocean-view or balcony accommodation. We are first-time cruisers but are also interested in Cancun all-inclusive resorts.';
const TODAY = new Date('2026-12-01T12:00:00Z');

function commonsFile(n, category, { license = 'CC BY-SA 4.0', width = 4000, mime = 'image/jpeg' } = {}) {
  const name = `${category.replace(/[^A-Za-z0-9]+/g, '_')}_fixture_${n}.jpg`;
  return {
    pageid: Math.abs([...`${category}${n}`].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7)),
    title: `File:${name}`,
    imageinfo: [{
      url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${name}`,
      thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${name}/1280px-${name}`,
      thumbwidth: 1280,
      thumbheight: 853,
      width,
      height: Math.round(width * 0.66),
      mime,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}`,
      extmetadata: {
        Artist: { value: `<a href="//commons.wikimedia.org/wiki/User:Fixture">Fixture Photographer ${n}</a>` },
        LicenseShortName: { value: license },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        ImageDescription: { value: `TEST FIXTURE photo ${n} for ${category}` },
      },
    }],
  };
}

function commonsCategoryResponse(category, count = 3, opts = {}) {
  return { batchcomplete: true, query: { pages: Array.from({ length: count }, (_, i) => commonsFile(i + 1, category, opts)) } };
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/**
 * A fetch replacement. options.commons: 'ok' | 'fail' | 'empty'; options.weather: 'ok' | 'fail'.
 * Records every URL it was asked for in fakeFetch.calls.
 */
function fakeFetch({ commons = 'ok', weather = 'ok' } = {}) {
  const calls = [];
  const fn = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://commons.wikimedia.org/')) {
      if (commons === 'fail') throw new Error('TEST FIXTURE: Commons unreachable');
      const cat = decodeURIComponent(new URL(u).searchParams.get('gcmtitle') || '').replace(/^Category:/, '');
      return jsonResponse(commons === 'empty' ? { batchcomplete: true } : commonsCategoryResponse(cat, 3));
    }
    if (u.startsWith('https://archive-api.open-meteo.com/')) {
      if (weather === 'fail') return jsonResponse({}, 503);
      // TEST FIXTURE climate: warm Caribbean January.
      return jsonResponse({ daily: { temperature_2m_max: [28.4, 28.1, 27.9], temperature_2m_min: [22.0, 21.8, 22.3], precipitation_sum: [0.4, 1.2, 0] } });
    }
    if (u.startsWith('https://marine-api.open-meteo.com/')) {
      if (weather === 'fail') return jsonResponse({}, 503);
      return jsonResponse({ daily: { sea_surface_temperature_max: [26.5, 26.4, 26.6] } });
    }
    throw new Error(`TEST FIXTURE: unexpected network call ${u}`);
  };
  fn.calls = calls;
  return fn;
}

/** node:test diagnostic the Test Center reporter reads as the test's actual output. */
function recordActual(t, value) {
  t.diagnostic(`tc:actual ${JSON.stringify(value)}`);
}

module.exports = { BENCHMARK_REQUEST, TODAY, commonsCategoryResponse, commonsFile, fakeFetch, jsonResponse, recordActual };
