// US-only geocoder using Census Geocoder (city/address) with Zippopotam.us as a ZIP fallback.
// Returns null when input cannot be resolved. Includes a tiny in-memory LRU cache.

interface GeocodeResult {
  lat: number;
  lng: number;
  matchedAddress: string;
  city?: string;
  state?: string;
  zip?: string;
}

const CACHE_MAX = 200;
const cache = new Map<string, GeocodeResult | null>();

function cacheGet(key: string): GeocodeResult | null | undefined {
  if (!cache.has(key)) return undefined;
  const v = cache.get(key)!;
  cache.delete(key);
  cache.set(key, v);
  return v;
}

function cacheSet(key: string, value: GeocodeResult | null) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  if (cache.size > CACHE_MAX) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
}

function normalize(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

const ZIP_RE = /^\d{5}(-\d{4})?$/;

async function fetchJson(url: string, timeoutMs = 6000): Promise<any | null> {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "Giftly/1.0" } });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function censusOneline(query: string): Promise<GeocodeResult | null> {
  const url =
    "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress" +
    `?address=${encodeURIComponent(query)}&benchmark=Public_AR_Current&format=json`;
  const data = await fetchJson(url);
  const match = data?.result?.addressMatches?.[0];
  if (!match) return null;
  const lng = Number(match.coordinates?.x);
  const lat = Number(match.coordinates?.y);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  const comp = match.addressComponents || {};
  return {
    lat,
    lng,
    matchedAddress: match.matchedAddress || query,
    city: comp.city || undefined,
    state: comp.state || undefined,
    zip: comp.zip || undefined,
  };
}

async function nominatimSearch(query: string): Promise<GeocodeResult | null> {
  // Nominatim (OSM) — used as a city fallback when Census can't match.
  // Restricted to US results; requires a descriptive User-Agent (set in fetchJson).
  const url =
    "https://nominatim.openstreetmap.org/search" +
    `?q=${encodeURIComponent(query)}&countrycodes=us&format=json&limit=1&addressdetails=1`;
  const data = await fetchJson(url);
  const hit = Array.isArray(data) ? data[0] : null;
  if (!hit) return null;
  const lat = Number(hit.lat);
  const lng = Number(hit.lon);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  const addr = hit.address || {};
  const stateAbbrevs: Record<string, string> = {
    Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
    Colorado: "CO", Connecticut: "CT", Delaware: "DE", Florida: "FL", Georgia: "GA",
    Hawaii: "HI", Idaho: "ID", Illinois: "IL", Indiana: "IN", Iowa: "IA", Kansas: "KS",
    Kentucky: "KY", Louisiana: "LA", Maine: "ME", Maryland: "MD", Massachusetts: "MA",
    Michigan: "MI", Minnesota: "MN", Mississippi: "MS", Missouri: "MO", Montana: "MT",
    Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH", "New Jersey": "NJ",
    "New Mexico": "NM", "New York": "NY", "North Carolina": "NC", "North Dakota": "ND",
    Ohio: "OH", Oklahoma: "OK", Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI",
    "South Carolina": "SC", "South Dakota": "SD", Tennessee: "TN", Texas: "TX",
    Utah: "UT", Vermont: "VT", Virginia: "VA", Washington: "WA", "West Virginia": "WV",
    Wisconsin: "WI", Wyoming: "WY", "District of Columbia": "DC",
  };
  const stateAbbr = addr.state ? stateAbbrevs[addr.state] || addr.state : undefined;
  const city = addr.city || addr.town || addr.village || addr.hamlet || addr.county || undefined;
  return {
    lat,
    lng,
    matchedAddress: hit.display_name || query,
    city,
    state: stateAbbr,
    zip: addr.postcode || undefined,
  };
}

async function zippopotamZip(zip5: string): Promise<GeocodeResult | null> {
  const url = `https://api.zippopotam.us/us/${zip5}`;
  const data = await fetchJson(url);
  const place = data?.places?.[0];
  if (!place) return null;
  const lat = Number(place.latitude);
  const lng = Number(place.longitude);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  return {
    lat,
    lng,
    matchedAddress: `${place["place name"]}, ${place["state abbreviation"]} ${zip5}`,
    city: place["place name"],
    state: place["state abbreviation"],
    zip: zip5,
  };
}

/** Geocode a free-form US ZIP or city query. Returns null if not resolvable. */
export async function geocodeQuery(raw: string): Promise<GeocodeResult | null> {
  if (!raw) return null;
  const q = raw.trim();
  if (!q) return null;
  const key = normalize(q);
  const cached = cacheGet(key);
  if (cached !== undefined) return cached;

  let result: GeocodeResult | null = null;

  if (ZIP_RE.test(q)) {
    const zip5 = q.slice(0, 5);
    result = await zippopotamZip(zip5);
    if (!result) result = await censusOneline(zip5);
  } else {
    // City — try Census first (works for full street addresses), then fall back
    // to Nominatim (OSM), which handles bare city/state queries like "Austin, TX".
    const queryStr = q.includes(",") ? q : `${q}, USA`;
    result = await censusOneline(queryStr);
    if (!result) result = await nominatimSearch(q);
  }

  cacheSet(key, result);
  return result;
}

/** Geocode a full street address (used for restaurant CRUD). */
export async function geocodeAddress(parts: {
  address: string;
  city: string;
  state?: string | null;
  zip?: string | null;
}): Promise<GeocodeResult | null> {
  const pieces = [parts.address, parts.city, parts.state, parts.zip].filter(Boolean).join(", ");
  const key = `addr::${normalize(pieces)}`;
  const cached = cacheGet(key);
  if (cached !== undefined) return cached;
  let result = await censusOneline(pieces);
  if (!result) result = await nominatimSearch(pieces);
  cacheSet(key, result);
  return result;
}

// ---------- Suggestions (autocomplete) ----------

export interface LocationSuggestion {
  label: string;
  query: string;
  lat: number;
  lng: number;
  city?: string;
  state?: string;
  zip?: string;
  kind: "city" | "zip";
}

const SUGGEST_CACHE_MAX = 200;
const suggestCache = new Map<string, LocationSuggestion[]>();

function suggestCacheGet(key: string): LocationSuggestion[] | undefined {
  if (!suggestCache.has(key)) return undefined;
  const v = suggestCache.get(key)!;
  suggestCache.delete(key);
  suggestCache.set(key, v);
  return v;
}

function suggestCacheSet(key: string, value: LocationSuggestion[]) {
  if (suggestCache.has(key)) suggestCache.delete(key);
  suggestCache.set(key, value);
  if (suggestCache.size > SUGGEST_CACHE_MAX) {
    const firstKey = suggestCache.keys().next().value;
    if (firstKey !== undefined) suggestCache.delete(firstKey);
  }
}

const STATE_ABBREVS: Record<string, string> = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
  Colorado: "CO", Connecticut: "CT", Delaware: "DE", Florida: "FL", Georgia: "GA",
  Hawaii: "HI", Idaho: "ID", Illinois: "IL", Indiana: "IN", Iowa: "IA", Kansas: "KS",
  Kentucky: "KY", Louisiana: "LA", Maine: "ME", Maryland: "MD", Massachusetts: "MA",
  Michigan: "MI", Minnesota: "MN", Mississippi: "MS", Missouri: "MO", Montana: "MT",
  Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH", "New Jersey": "NJ",
  "New Mexico": "NM", "New York": "NY", "North Carolina": "NC", "North Dakota": "ND",
  Ohio: "OH", Oklahoma: "OK", Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI",
  "South Carolina": "SC", "South Dakota": "SD", Tennessee: "TN", Texas: "TX",
  Utah: "UT", Vermont: "VT", Virginia: "VA", Washington: "WA", "West Virginia": "WV",
  Wisconsin: "WI", Wyoming: "WY", "District of Columbia": "DC",
};

async function nominatimSuggestCities(query: string, limit: number): Promise<LocationSuggestion[]> {
  const url =
    "https://nominatim.openstreetmap.org/search" +
    `?q=${encodeURIComponent(query)}&countrycodes=us&format=json&limit=${limit}&addressdetails=1`;
  const data = await fetchJson(url);
  if (!Array.isArray(data)) return [];
  const out: LocationSuggestion[] = [];
  const seen = new Set<string>();
  for (const hit of data) {
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    if (!isFinite(lat) || !isFinite(lng)) continue;
    const addr = hit.address || {};
    const city = addr.city || addr.town || addr.village || addr.hamlet || addr.county;
    const stateAbbr = addr.state ? STATE_ABBREVS[addr.state] || addr.state : undefined;
    if (!city || !stateAbbr) continue;
    const label = `${city}, ${stateAbbr}`;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({
      label,
      query: label,
      lat,
      lng,
      city,
      state: stateAbbr,
      zip: addr.postcode || undefined,
      kind: "city",
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function nominatimSuggestByPostalcode(postalcode: string, limit: number): Promise<LocationSuggestion[]> {
  const url =
    "https://nominatim.openstreetmap.org/search" +
    `?postalcode=${encodeURIComponent(postalcode)}&countrycodes=us&format=json&limit=${limit}&addressdetails=1`;
  const data = await fetchJson(url);
  if (!Array.isArray(data)) return [];
  const out: LocationSuggestion[] = [];
  const seen = new Set<string>();
  for (const hit of data) {
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    if (!isFinite(lat) || !isFinite(lng)) continue;
    const addr = hit.address || {};
    const zip = addr.postcode || postalcode;
    const city = addr.city || addr.town || addr.village || addr.hamlet || addr.county;
    const stateAbbr = addr.state ? STATE_ABBREVS[addr.state] || addr.state : undefined;
    const label =
      city && stateAbbr ? `${zip} — ${city}, ${stateAbbr}` : `${zip}`;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({
      label,
      query: zip,
      lat,
      lng,
      city,
      state: stateAbbr,
      zip,
      kind: "zip",
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** Suggest US cities or ZIPs matching the given partial query. Returns up to `limit` items. */
export async function suggestLocations(raw: string, limit = 5): Promise<LocationSuggestion[]> {
  if (!raw) return [];
  const q = raw.trim();
  if (q.length < 2) return [];
  const key = `${normalize(q)}::${limit}`;
  const cached = suggestCacheGet(key);
  if (cached !== undefined) return cached;

  let result: LocationSuggestion[] = [];
  if (/^\d{2,5}$/.test(q)) {
    // Partial or full ZIP
    if (q.length === 5) {
      const zipMatch = await zippopotamZip(q);
      if (zipMatch) {
        result.push({
          label: `${q} — ${zipMatch.city}, ${zipMatch.state}`,
          query: q,
          lat: zipMatch.lat,
          lng: zipMatch.lng,
          city: zipMatch.city,
          state: zipMatch.state,
          zip: q,
          kind: "zip",
        });
      }
    }
    if (result.length < limit) {
      const more = await nominatimSuggestByPostalcode(q, limit - result.length);
      const seen = new Set(result.map((r) => r.label));
      for (const s of more) {
        if (seen.has(s.label)) continue;
        result.push(s);
        if (result.length >= limit) break;
      }
    }
  } else {
    result = await nominatimSuggestCities(q, limit);
  }

  suggestCacheSet(key, result);
  return result;
}

export type { GeocodeResult };
