// Postal code -> approximate location, without sending the postal code anywhere: the first
// three characters (the forward sortation area, FSA) are looked up in data/fsa.json, built
// from GeoNames' Canadian postal code centroids (CC BY 4.0, https://www.geonames.org/).

export const normalizePostal = (p) => (p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** "n6a1b1" -> "N6A 1B1". @param {string | undefined} p */
export const formatPostal = (p) => normalizePostal(p).replace(/^(.{3})(.+)$/, "$1 $2");

// Letter, digit, letter, digit, letter, digit. Canada Post never uses D, F, I, O, Q or U, and
// W and Z never come first.
const POSTAL = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/;

/**
 * What's wrong with a postal code, or null if it's valid: the right shape, and (given the
 * table) a postal area that exists.
 * @param {string | undefined} postal
 * @param {Record<string, unknown>} [fsaTable]
 */
export function postalProblem(postal, fsaTable) {
  const p = normalizePostal(postal);
  if (!POSTAL.test(p)) return "Enter a full postal code, like K1A 0B1.";
  if (fsaTable && !fsaTable[p.slice(0, 3)]) return `${p.slice(0, 3)} isn't a postal area we know.`;
  return null;
}

/**
 * The postal code's area: { fsa, point: [lat, lng], place } (place is GeoNames' name for
 * the area, e.g. "London (Fanshawe / Stoneybrook / ...)"), or null if it isn't a known FSA.
 * @param {string} postal
 * @param {Record<string, [number, number, string?]>} fsaTable
 * @returns {{ fsa: string, point: [number, number], place: string } | null}
 */
export function locate(postal, fsaTable) {
  const fsa = normalizePostal(postal).slice(0, 3);
  const row = fsaTable[fsa];
  return row ? { fsa, point: [row[0], row[1]], place: row[2] ?? "" } : null;
}

// A postal code's first letter names its province or territory.
/** @type {Record<string, string>} */
const PROVINCES = {
  A: "NL", B: "NS", C: "PE", E: "NB", G: "QC", H: "QC", J: "QC", K: "ON", L: "ON", M: "ON",
  N: "ON", P: "ON", R: "MB", S: "SK", T: "AB", V: "BC", X: "NT", Y: "YT",
};
/** The province of a postal code ("ON", "QC", ...), or null. @param {string | undefined} postal */
export const province = (postal) => PROVINCES[normalizePostal(postal).charAt(0)] ?? null;

/** Lowercase words of 4+ letters in a place name, for matching store page slugs. */
export const placeWords = (place) =>
  [...new Set(place.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 4))];

// A chain with no store this close to the postal code is skipped.
export const MAX_STORE_KM = 25;

/** Great-circle distance in km. @param {[number, number]} a @param {[number, number]} b */
export function distanceKm([lat1, lng1], [lat2, lng2]) {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}
