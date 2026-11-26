import type { PlacePhoto } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { mediaUrl } from "@/lib/media";
import { queryTerms } from "@/lib/pois";

/**
 * The best available photo of a place:
 *  1. a photo uploaded by staff;
 *  2. a photo on Wikimedia Commons taken within 150 m whose title names the place
 *     ("Gabriela Silang Monument, Makati.jpg"), with its author and license.
 * Commons is asked once per place (the answer, found or not, is kept for 60 days). Only the
 * coordinates are sent; nothing about the visitor.
 */

const USER_AGENT = "BizFinder/1.0 (Philippine places directory; open-source software)";
const IGNORE = new Set([
  "the", "of", "and", "ng", "sa", "de", "la", "del", "san", "santa", "sto", "sta", "st", "inc", "corp", "co", "branch", "philippines",
  "store", "shop", "center", "centre", "office", "building", "bldg", "station", "hall", "house", "market", "school", "church", "chapel",
  "restaurant", "cafe", "hotel", "inn", "resort", "bank", "atm", "hospital", "clinic", "pharmacy", "park", "plaza", "barangay", "brgy",
  "city", "municipal", "national", "elementary", "high", "file", "jpg", "jpeg", "png", "img", "dsc", "photo", "view",
]);

const significant = (s: string) => queryTerms(s).words.filter((w) => w.length >= 3 && !IGNORE.has(w) && !/^\d+$/.test(w));

/** True when the file title names the place: every distinctive word of the name (at least one) appears in it. */
function titleMatches(placeName: string, title: string) {
  const want = significant(placeName);
  if (!want.length) return false;
  const have = new Set(queryTerms(title.replace(/^File:/i, "").replace(/\.[a-z0-9]+$/i, "")).words);
  return want.every((w) => have.has(w));
}

const stripHtml = (s: string | undefined) => (s ? s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 120) : null);

type CommonsPage = {
  title: string;
  imageinfo?: { thumburl?: string; url: string; descriptionurl: string; mime: string; width: number; extmetadata?: Record<string, { value: string }> }[];
};

async function searchCommons(name: string, lat: number, lon: number) {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  for (const [k, v] of Object.entries({
    action: "query", format: "json", formatversion: "2", generator: "geosearch", ggsnamespace: "6",
    ggscoord: `${lat.toFixed(6)}|${lon.toFixed(6)}`, ggsradius: "150", ggslimit: "30",
    prop: "imageinfo", iiprop: "url|mime|size|extmetadata", iiurlwidth: "1280", iiextmetadatafilter: "Artist|LicenseShortName",
  })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Commons answered ${res.status}`);
  const body = (await res.json()) as { query?: { pages?: CommonsPage[] } };
  for (const page of body.query?.pages ?? []) {
    const info = page.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime) || info.width < 480) continue;
    if (!titleMatches(name, page.title)) continue;
    return {
      url: info.thumburl ?? info.url,
      thumbUrl: (info.thumburl ?? info.url).replace(/\/1280px-/, "/500px-"),
      pageUrl: info.descriptionurl,
      title: page.title,
      author: stripHtml(info.extmetadata?.Artist?.value),
      license: stripHtml(info.extmetadata?.LicenseShortName?.value),
    };
  }
  return null;
}

export async function placePhoto(id: number): Promise<PlacePhoto | null> {
  const [poi] = await sql<{ name: string; lat: number; lon: number; photo_id: string | null; status: string }[]>`
    SELECT name, ST_Y(geom) AS lat, ST_X(geom) AS lon, photo_id, status FROM pois WHERE id = ${id}`;
  if (!poi || poi.status !== "active") return null;
  if (poi.photo_id) {
    return { url: mediaUrl(poi.photo_id)!, thumbUrl: mediaUrl(poi.photo_id, "thumb")!, source: "upload", credit: null, license: null, link: null };
  }
  if (!significant(poi.name).length) return null; // generic names ("Sari-sari Store") have no photo of their own

  const [cached] = await sql<{ url: string | null; thumb_url: string | null; page_url: string | null; author: string | null; license: string | null }[]>`
    SELECT url, thumb_url, page_url, author, license FROM poi_photo_lookups WHERE poi_id = ${id} AND checked_at > now() - interval '60 days'`;
  if (cached) {
    return cached.url ? { url: cached.url, thumbUrl: cached.thumb_url ?? cached.url, source: "commons", credit: cached.author, license: cached.license, link: cached.page_url } : null;
  }
  let found: Awaited<ReturnType<typeof searchCommons>>;
  try {
    found = await searchCommons(poi.name, poi.lat, poi.lon);
  } catch {
    return null; // offline or slow: try again next time
  }
  await sql`
    INSERT INTO poi_photo_lookups (poi_id, url, thumb_url, page_url, title, author, license, checked_at)
    VALUES (${id}, ${found?.url ?? null}, ${found?.thumbUrl ?? null}, ${found?.pageUrl ?? null}, ${found?.title ?? null}, ${found?.author ?? null}, ${found?.license ?? null}, now())
    ON CONFLICT (poi_id) DO UPDATE SET url = EXCLUDED.url, thumb_url = EXCLUDED.thumb_url, page_url = EXCLUDED.page_url, title = EXCLUDED.title,
                                       author = EXCLUDED.author, license = EXCLUDED.license, checked_at = now()`.catch(() => {});
  return found ? { url: found.url, thumbUrl: found.thumbUrl, source: "commons", credit: found.author, license: found.license, link: found.pageUrl } : null;
}
