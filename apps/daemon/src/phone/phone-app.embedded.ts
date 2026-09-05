/** Source-mode fallback. The build supplies immutable gzip/base64 assets
 * through an isolated loader; this file is never rewritten during compilation.
 * Source daemons may instead read TEND_MOBILE_APP_DIR (phone-app.ts).
 */
export const EMBEDDED_PHONE_APP: Readonly<Record<string, string>> = {}
