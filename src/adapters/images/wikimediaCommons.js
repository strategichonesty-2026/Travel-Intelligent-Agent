/**
 * Wikimedia Commons image adapter (official MediaWiki API, no key, free).
 *
 * Why Commons first: it holds real, community-contributed photographs of *specific* ships,
 * resorts, beaches and ports, each with a machine-readable license and author. Files are listed
 * from a curated Commons *category* for the exact subject (e.g. "MSC Seaside (ship, 2017)"), so a
 * photo is only ever associated with the subject its category names — never a keyword guess.
 *
 * Terms respected: API use with a descriptive User-Agent (Wikimedia policy), hotlinking of
 * upload.wikimedia.org thumbnails is permitted, attribution (author + license + link) is stored
 * and shown on every image. Only licenses that allow commercial reuse are accepted (CC0, public
 * domain, CC BY, CC BY-SA); NC/ND/fair-use files are skipped.
 */

const API = 'https://commons.wikimedia.org/w/api.php';
// Standard thumbnail steps served by Wikimedia (non-standard widths may be refused).
const THUMB_WIDTHS = [500, 960, 1280];

function userAgent() {
  return `TravelIntelligenceAgent/0.2 (${process.env.PUBLIC_SITE_URL || 'travel advisor app'}; image attribution lookup)`;
}

function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

const ALLOWED_LICENSE = /^(cc0|public domain|pd|cc by(-sa)? \d(\.\d)?|cc by(-sa)?$|cc by(-sa)? \d\.\d [a-z-]+)/i;
const DISALLOWED_LICENSE = /\b(nc|nd|non-?commercial|no ?deriv|fair use)\b/i;

function isCommercialFriendlyLicense(short) {
  const s = String(short || '').trim();
  if (!s || DISALLOWED_LICENSE.test(s)) return false;
  return ALLOWED_LICENSE.test(s) || /^public domain/i.test(s);
}

function thumbSrcset(thumbUrl, originalWidth) {
  const m = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/)(\d+)px-([^/]+)$/.exec(thumbUrl || '');
  if (!m) return null;
  return THUMB_WIDTHS.filter((w) => !originalWidth || w <= originalWidth).map((w) => `${m[1]}${w}px-${m[3]} ${w}w`).join(', ');
}

/** Maps one MediaWiki page (with imageinfo) to a provider-neutral image candidate, or null. */
function mapPage(page) {
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  const meta = info.extmetadata || {};
  const license = stripHtml(meta.LicenseShortName?.value);
  return {
    provider: 'Wikimedia Commons',
    providerImageId: String(page.pageid ?? page.title),
    title: page.title,
    url: info.thumburl || info.url,
    srcset: thumbSrcset(info.thumburl, info.width),
    width: info.thumbwidth || info.width || null,
    height: info.thumbheight || info.height || null,
    mime: info.mime || null,
    sourcePage: info.descriptionurl || null,
    attribution: stripHtml(meta.Artist?.value) || 'Unknown author',
    license: license || null,
    licenseUrl: meta.LicenseUrl?.value || null,
    description: stripHtml(meta.ImageDescription?.value).slice(0, 300) || null,
    licenseOk: isCommercialFriendlyLicense(license),
  };
}

/**
 * Lists photos in one Commons category. Returns { ok, images, error }.
 * `fetchImpl` is injectable for tests (default: global fetch).
 */
async function listCategoryImages(category, { limit = 12, fetchImpl = fetch } = {}) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'categorymembers',
    gcmtitle: `Category:${category}`,
    gcmtype: 'file',
    gcmlimit: String(Math.min(limit * 2, 40)),
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '1280',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|ImageDescription',
  });
  try {
    const res = await fetchImpl(`${API}?${params}`, { headers: { 'User-Agent': userAgent(), 'Api-User-Agent': userAgent() }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { ok: false, images: [], error: `Commons HTTP ${res.status}` };
    const body = await res.json();
    const pages = body?.query?.pages || [];
    const images = pages
      .map(mapPage)
      .filter(Boolean)
      .filter((img) => /^image\/(jpeg|png|webp)$/.test(img.mime || ''))
      .filter((img) => (img.width || 0) >= 480);
    return { ok: true, images: images.slice(0, limit), error: null };
  } catch (err) {
    return { ok: false, images: [], error: `Commons request failed: ${err.message}` };
  }
}

module.exports = { listCategoryImages, mapPage, isCommercialFriendlyLicense, thumbSrcset };
