/**
 * Resource catalog loader — the worldwide infrastructure catalog
 * (resource-catalog.json) that the fleet_catalog MCP tool serves.
 *
 * The catalog is curated, researched data (seeded 2026-11-27 from official
 * documentation — see FLEET_RESEARCH_AND_STRATEGY.md). It is NOT a live
 * discovery feed: entries carry their verification status, and nothing in
 * it is a promise of capacity. freeStatus values:
 *   'verified-usable' — free, no card, usable for the stated purpose today
 *   'potential'       — real, but gated (card, eligibility, application, or
 *                       the operator's own hardware)
 *   'unsuitable'      — paid, prohibited, too small, or technically unable
 *                       to run Android for this fleet
 *
 * Each entry also carries a round-3 `category` from CATALOG_CATEGORIES —
 * a finer taxonomy of the same researched facts (e.g. the verified-usable
 * entries are all real but limited to test runs/sessions/CI, so they are
 * 'FREE BUT LIMITED'; only user-owned hardware nodes are a verified free
 * AND compatible persistent fleet source). freeStatus is unchanged.
 */
import fs from 'node:fs';

/** The round-3 catalog taxonomy: the only values an entry's `category`
 * may take. */
export const CATALOG_CATEGORIES = [
  'VERIFIED FREE AND COMPATIBLE',
  'FREE BUT NOT YET TECHNICALLY VERIFIED',
  'FREE BUT LIMITED',
  'TEMPORARY',
  'CARD REQUIRED',
  'PAID',
  'UNSUITABLE',
  'SHUTDOWN OR NO LONGER AVAILABLE',
];

const CATALOG_URL = new URL('./resource-catalog.json', import.meta.url);
let cached = null;

export function loadCatalog() {
  if (cached) return cached;
  const data = JSON.parse(fs.readFileSync(CATALOG_URL, 'utf8'));
  if (!data || !Array.isArray(data.entries)) throw new Error('resource-catalog.json is malformed: expected an entries array');
  cached = data;
  return cached;
}

export function catalogSummary(catalog = loadCatalog()) {
  const byStatus = { 'verified-usable': 0, 'potential': 0, 'unsuitable': 0 };
  const byCategory = Object.fromEntries(CATALOG_CATEGORIES.map(c => [c, 0]));
  for (const e of catalog.entries) {
    if (Object.prototype.hasOwnProperty.call(byStatus, e.freeStatus)) byStatus[e.freeStatus]++;
    if (Object.prototype.hasOwnProperty.call(byCategory, e.category)) byCategory[e.category]++;
  }
  return { generated: catalog.generated, total: catalog.entries.length, byStatus, byCategory };
}
