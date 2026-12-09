// Runs in a store site's robots.txt, but acts only when this extension's offscreen document
// frames it (see offscreen.js): makes the requests it's sent from the site's origin, as the
// site's own pages do, and posts back the responses.
(() => {
  const parentOrigin = new URL(chrome.runtime.getURL("")).origin;
  if (window.top === window || location.ancestorOrigins?.[0] !== parentOrigin) return;
  window.addEventListener("message", async (e) => {
    if (e.source !== window.parent || e.origin !== parentOrigin || e.data?.type !== "site-fetch") return;
    const { id, url, init } = e.data;
    try {
      // a small random wait (50-300 ms), so requests don't go out in lockstep (lib/polite.js)
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 250));
      const res = await fetch(url, init);
      parent.postMessage({ type: "site-fetch", id, ok: res.ok, status: res.status, text: await res.text() }, parentOrigin);
    } catch (err) {
      parent.postMessage({ type: "site-fetch", id, error: String(err) }, parentOrigin);
    }
  });
  parent.postMessage({ type: "site-ready" }, parentOrigin);
})();
