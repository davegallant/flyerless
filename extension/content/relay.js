// Runs in a store site's robots.txt, but acts only when this extension frames it (see frames.js):
// makes the requests it's sent from the site's origin, as the site's own pages do, and posts
// back the responses. Messages are taken only from the extension's origin and posted only to
// it, so a site framing robots.txt gets nothing. Chrome also checks the framer up front;
// Firefox has no location.ancestorOrigins and relies on the origin checks.
(() => {
  const parentOrigin = new URL(chrome.runtime.getURL("")).origin;
  if (window.top === window) return;
  if (location.ancestorOrigins && location.ancestorOrigins[0] !== parentOrigin) return;
  // Firefox: a content script's own fetch() isn't the page's (no cookies, no Origin of the
  // site); content.fetch is. Chrome has no `content`, and its fetch is already the page's.
  const { content, cloneInto } = /** @type {any} */ (globalThis);
  const pageFetch = content?.fetch ? (url, init) => content.fetch(url, cloneInto(init, window)) : fetch;
  window.addEventListener("message", async (e) => {
    if (e.source !== window.parent || e.origin !== parentOrigin || e.data?.type !== "site-fetch") return;
    const { id, url, init } = e.data;
    try {
      // a small random wait (50-300 ms), so requests don't go out in lockstep (lib/polite.js)
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 250));
      const res = await pageFetch(url, init);
      parent.postMessage({ type: "site-fetch", id, ok: res.ok, status: res.status, text: await res.text() }, parentOrigin);
    } catch (err) {
      parent.postMessage({ type: "site-fetch", id, error: String(err) }, parentOrigin);
    }
  });
  parent.postMessage({ type: "site-ready" }, parentOrigin);
})();
