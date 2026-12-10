// Hidden frames for the sites that only answer their own pages. For each job it frames a store
// site's robots.txt, where content/relay.js makes requests on its behalf from the site's origin,
// and runs that store's fetcher with them. Chrome runs this in an offscreen document
// (offscreen.js); Firefox's background is a page, so background.js runs it there.

import { fetchPcxFlyer } from "./lib/pcexpress.js";
import { fetchSobeysFlyer } from "./lib/sobeys.js";

const JOBS = { pcexpress: fetchPcxFlyer, sobeys: fetchSobeysFlyer };

/** @param {{ origin: string, job: "pcexpress" | "sobeys", args: any }} msg */
export async function runJob({ origin, job, args }) {
  const frame = document.createElement("iframe");
  const pending = new Map();
  let nextId = 0;
  let ready;
  const loaded = new Promise((resolve, reject) => {
    ready = resolve;
    setTimeout(() => reject(new Error(`${new URL(origin).host} didn't load`)), 20000);
  });
  const onMessage = (e) => {
    if (e.source !== frame.contentWindow || e.origin !== origin) return;
    if (e.data?.type === "site-ready") ready();
    if (e.data?.type === "site-fetch") {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    }
  };
  window.addEventListener("message", onMessage);
  frame.src = `${origin}/robots.txt`;
  (document.body ?? document.documentElement).append(frame);
  try {
    await loaded;
    // fetch() through the frame, returning just what the fetchers use of a Response
    const siteFetch = (url, init = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, (r) => (r.error ? reject(new Error(r.error)) : resolve({
        ok: r.ok,
        status: r.status,
        text: async () => r.text,
        json: async () => JSON.parse(r.text),
      })));
      frame.contentWindow?.postMessage({ type: "site-fetch", id, url: String(url), init }, origin);
    });
    return await /** @type {(...a: any[]) => Promise<any>} */ (JOBS[job])(...args, siteFetch);
  } finally {
    window.removeEventListener("message", onMessage);
    frame.remove();
  }
}
