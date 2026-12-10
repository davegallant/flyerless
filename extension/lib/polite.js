// Requests to store sites and APIs wait a small random time first, so they don't go out in
// lockstep bursts. Fixed pauses (between Metro pages, Farm Boy's crawl delay) get it too.

export const JITTER_MIN_MS = 50;
export const JITTER_MAX_MS = 300;

/** A random wait in [JITTER_MIN_MS, JITTER_MAX_MS]. @param {() => number} [random] */
export const jitter = (random = Math.random) => Math.round(JITTER_MIN_MS + random() * (JITTER_MAX_MS - JITTER_MIN_MS));

/** @param {number} ms */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Sleep `ms` plus a jitter. @param {number} [ms] */
export const pause = (ms = 0) => sleep(ms + jitter());

// A request that hasn't answered in this long fails, so a stalled site can't hold up an update.
export const FETCH_TIMEOUT_MS = 30_000;

/** fetch(), after a jitter, giving up after FETCH_TIMEOUT_MS. @param {string} url @param {RequestInit} [init] */
export async function politeFetch(url, init = {}) {
  await pause();
  return fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), ...init });
}
