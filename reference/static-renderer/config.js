// app/config.js
// Static no-op served from the `app/` dir so the Tauri (desktop) load of
// index.html does not 404 on the <script src="./config.js"> tag. Under the
// desktop transport `window.__TAURI__` is present and this file leaves
// `window.__TEND_SERVE__` null, so the renderer takes the Tauri-IPC path.
//
// The localhost serve process SHADOWS this path: `GET /config.js` is generated,
// not read from disk, and emits the token-bearing body
//   window.__TEND_SERVE__ = { token: "<hex>", base: "" };
// which selects the HTTP transport. This keeps the renderer no-build and keeps
// the per-process token out of any persisted HTML.
window.__TEND_SERVE__ = window.__TEND_SERVE__ ?? null;
