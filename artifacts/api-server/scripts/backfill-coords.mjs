// One-time backfill: geocode every restaurant missing latitude/longitude.
// Run with: node artifacts/api-server/scripts/backfill-coords.mjs
import pg from "pg";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function fetchJson(url, timeoutMs = 6000) {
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

async function censusGeocode(query) {
  const url =
    "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress" +
    `?address=${encodeURIComponent(query)}&benchmark=Public_AR_Current&format=json`;
  const data = await fetchJson(url);
  const m = data?.result?.addressMatches?.[0];
  if (!m) return null;
  const lat = Number(m.coordinates?.y);
  const lng = Number(m.coordinates?.x);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  return { lat, lng };
}

const { rows } = await pool.query(
  "SELECT id, name, address, city, state, zip FROM restaurants WHERE latitude IS NULL OR longitude IS NULL",
);
console.log(`Backfilling ${rows.length} restaurant(s)…`);
let ok = 0,
  failed = 0;
for (const r of rows) {
  const q = [r.address, r.city, r.state, r.zip].filter(Boolean).join(", ");
  const geo = await censusGeocode(q);
  if (!geo) {
    console.warn(`  ✗ ${r.name} — could not geocode "${q}"`);
    failed++;
    continue;
  }
  await pool.query("UPDATE restaurants SET latitude = $1, longitude = $2 WHERE id = $3", [
    geo.lat,
    geo.lng,
    r.id,
  ]);
  console.log(`  ✓ ${r.name} → ${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)}`);
  ok++;
  await new Promise((res) => setTimeout(res, 200));
}
console.log(`Done. Geocoded ${ok}, failed ${failed}.`);
await pool.end();
