// Sanity checks for extracted prices.

export const MAX_PLAUSIBLE_PRICE = 500;
export const MEDIAN_RATIO = 2; // flag a unit price more than 2x above or below the item's median
export const MIN_HISTORY = 3; // need at least this many past prices before comparing

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Human-readable flags; an empty array means the price looks fine.
 *  `history` holds earlier unit prices for the same item (same store, name and size). */
export function checkPrice(price, unitPrice, history) {
  const flags = [];
  if (!(price > 0)) flags.push("non-positive price");
  else if (price > MAX_PLAUSIBLE_PRICE) flags.push(`price $${price.toFixed(2)} looks too high`);
  // an unknown size just means no unit price, not a suspicious price
  if (unitPrice != null && history.length >= MIN_HISTORY) {
    const med = median(history);
    if (med > 0 && !(med / MEDIAN_RATIO <= unitPrice && unitPrice <= med * MEDIAN_RATIO)) {
      flags.push(`unit price ${unitPrice.toFixed(2)} far from median ${med.toFixed(2)}`);
    }
  }
  return flags;
}
