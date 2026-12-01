/**
 * Optional licensed stock-photo adapters (Unsplash, Pexels). Both are free with a self-service
 * API key and allow commercial use of their photos under their own licenses, but they are
 * keyword search results: a "Cancun beach" photo is NOT proof of a specific resort. The image
 * service therefore only ever uses these as ILLUSTRATIVE destination images, labeled as such.
 *
 * - Unsplash (UNSPLASH_ACCESS_KEY): API guidelines require hotlinking images.unsplash.com URLs,
 *   crediting the photographer and Unsplash with links, and calling the photo's
 *   download_location endpoint when the app uses a photo. Demo apps get 50 requests/hour.
 * - Pexels (PEXELS_API_KEY): requires a visible "Photo by X on Pexels" credit with links.
 *   Default limit 200 requests/hour, 20,000/month.
 * Neither is configured on the server today (no keys). Without a key, each returns configured:false.
 */

async function searchUnsplash(query, { perPage = 4, fetchImpl = fetch } = {}) {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return { configured: false, images: [] };
  try {
    const url = `https://api.unsplash.com/search/photos?${new URLSearchParams({ query, per_page: String(perPage), orientation: 'landscape', content_filter: 'high' })}`;
    const res = await fetchImpl(url, { headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { configured: true, images: [], error: `Unsplash HTTP ${res.status}` };
    const body = await res.json();
    const images = (body.results || []).map((p) => ({
      provider: 'Unsplash',
      providerImageId: p.id,
      url: p.urls?.regular,
      srcset: p.urls?.raw ? [640, 1080, 1600].map((w) => `${p.urls.raw}&w=${w}&fm=webp&q=75 ${w}w`).join(', ') : null,
      width: p.width,
      height: p.height,
      sourcePage: p.links?.html ? `${p.links.html}?utm_source=travel_intelligence_agent&utm_medium=referral` : null,
      attribution: p.user?.name ? `${p.user.name} on Unsplash` : 'Unsplash',
      license: 'Unsplash License',
      licenseUrl: 'https://unsplash.com/license',
      description: p.alt_description || p.description || null,
      downloadLocation: p.links?.download_location || null,
      licenseOk: true,
    }));
    return { configured: true, images };
  } catch (err) {
    return { configured: true, images: [], error: `Unsplash request failed: ${err.message}` };
  }
}

/** Unsplash requires this ping when a photo is used. Fire-and-forget; failures are ignored. */
async function trackUnsplashUse(downloadLocation, { fetchImpl = fetch } = {}) {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key || !downloadLocation || !/^https:\/\/api\.unsplash\.com\//.test(downloadLocation)) return;
  try {
    await fetchImpl(downloadLocation, { headers: { Authorization: `Client-ID ${key}` }, signal: AbortSignal.timeout(5000) });
  } catch {
    // tracking is best-effort
  }
}

async function searchPexels(query, { perPage = 4, fetchImpl = fetch } = {}) {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return { configured: false, images: [] };
  try {
    const url = `https://api.pexels.com/v1/search?${new URLSearchParams({ query, per_page: String(perPage), orientation: 'landscape' })}`;
    const res = await fetchImpl(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { configured: true, images: [], error: `Pexels HTTP ${res.status}` };
    const body = await res.json();
    const images = (body.photos || []).map((p) => ({
      provider: 'Pexels',
      providerImageId: String(p.id),
      url: p.src?.large,
      srcset: p.src ? `${p.src.medium} 350w, ${p.src.large} 940w, ${p.src.large2x} 1880w` : null,
      width: p.width,
      height: p.height,
      sourcePage: p.url,
      attribution: p.photographer ? `${p.photographer} on Pexels` : 'Pexels',
      license: 'Pexels License',
      licenseUrl: 'https://www.pexels.com/license/',
      description: p.alt || null,
      licenseOk: true,
    }));
    return { configured: true, images };
  } catch (err) {
    return { configured: true, images: [], error: `Pexels request failed: ${err.message}` };
  }
}

module.exports = { searchUnsplash, searchPexels, trackUnsplashUse };
