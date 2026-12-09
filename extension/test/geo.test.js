import assert from "node:assert/strict";
import { test } from "node:test";
import { distanceKm, formatPostal, locate, normalizePostal, placeWords, postalProblem, province } from "../lib/geo.js";

test("postal codes are checked for shape and a known area", () => {
  const table = { K1A: [45.4, -75.7], N6A: [43, -81.2] };
  assert.equal(formatPostal(" k1a0b1 "), "K1A 0B1");
  assert.equal(postalProblem("K1A 0B1", table), null);
  assert.equal(postalProblem("n6a1b1", table), null);
  assert.equal(postalProblem("K1A 0B1"), null); // shape only
  for (const bad of ["", "K1A", "K1A 0B", "11A 0B1", "D1A 0B1", "W1A 0B1", "K1A 0O1", "K1A 0B1 2"]) {
    assert.match(String(postalProblem(bad, table)), /full postal code/, bad);
  }
  assert.match(String(postalProblem("M5V 3L9", table)), /M5V isn't a postal area/);
});

test("postal codes name their province", () => {
  assert.equal(province("n6a 1b1"), "ON");
  assert.equal(province("H2X 1Y4"), "QC");
  assert.equal(province("V5K 0A1"), "BC");
  assert.equal(province(""), null);
  assert.equal(province(undefined), null);
  assert.equal(province("Z9Z 9Z9"), null);
});

test("postal codes locate by their first three characters", () => {
  /** @type {Record<string, [number, number, string]>} */
  const table = { K1A: [45.4215, -75.6972, "Ottawa (Parliament Hill)"] };
  assert.equal(normalizePostal(" k1a-0b1 "), "K1A0B1");
  assert.deepEqual(locate("k1a 0b1", table), { fsa: "K1A", point: [45.4215, -75.6972], place: "Ottawa (Parliament Hill)" });
  assert.equal(locate("Z9Z 9Z9", table), null);
});

test("distance between Toronto and Ottawa", () => {
  const km = distanceKm([43.6532, -79.3832], [45.4215, -75.6972]);
  assert.ok(km > 345 && km < 360, `got ${km}`);
});

test("place words for matching store pages", () => {
  assert.deepEqual(placeWords("Toronto (Downtown / Harbourfront)"), ["toronto", "downtown", "harbourfront"]);
  assert.deepEqual(placeWords("Montréal (Côte-des-Neiges)"), ["montreal", "cote", "neiges"]);
});
