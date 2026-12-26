export const webViewTooOld = (page: Document): boolean =>
  page.documentElement.dataset.webView === "too-old";
