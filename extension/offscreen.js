// Offscreen document (never shown), Chrome only: runs the hidden-frame jobs (frames.js) that
// the service worker sends it.

import { runJob } from "./frames.js";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen") return;
  runJob(msg).then(
    (result) => sendResponse({ result }),
    (err) => sendResponse({ error: err?.message ?? String(err) }),
  );
  return true;
});
