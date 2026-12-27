const site = "https://tend.brianmeier.dev";

export const text = (s: string) => Bun.escapeHTML(s);
export const arrow = `<svg class="g" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h12m-5-5 5 5-5 5"/></svg>`;
const wordmark = `<a class="wordmark" href="/" aria-label="Tend home"><i class="sprout-t"></i>end</a>`;

export const urlOf = (path: string) => site + path;

/** One page of the releases or the blog, under the site bar the docs share. */
export const frame = (
  {
    section,
    path,
    name,
    description,
    image,
    head = "",
  }: {
    readonly section: "releases" | "blog";
    readonly path: string;
    readonly name: string;
    readonly description: string;
    readonly image?: { readonly path: string; readonly alt: string };
    readonly head?: string;
  },
  content: string,
) => {
  const hub = path === `/${section}/`;
  const url = urlOf(path);
  const link = (to: typeof section, label: string) =>
    `<a class="keep" href="/${to}/"${to === section ? ` aria-current="${hub ? "page" : "location"}"` : ""}>${label}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${text(name)}</title>
  <meta name="description" content="${text(description)}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="${hub ? "website" : "article"}">
  <meta property="og:site_name" content="Tend">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${text(name)}">
  <meta property="og:description" content="${text(description)}">
  ${
    image
      ? `<meta property="og:image" content="${urlOf(image.path)}">
  <meta property="og:image:alt" content="${text(image.alt)}">
  <meta name="twitter:card" content="summary_large_image">`
      : '<meta name="twitter:card" content="summary">'
  }
  <link rel="icon" href="/tendy/icon.png" type="image/png">
  <link rel="apple-touch-icon" href="/tendy/touch-icon.png">
  <link rel="stylesheet" href="/docs/docs.css">
  <link rel="stylesheet" href="/releases/releases.css">
  <script src="/theme-toggle.js"></script>
  ${head}
</head>
<body>
  <header class="site-head">
    <div class="wrap">
      ${wordmark}
      <nav class="site-nav" aria-label="Site">
        ${link("releases", "Releases")}
        ${link("blog", "Blog")}
        <a class="keep" href="/docs/">Docs</a>
        <a href="https://github.com/brianjmeier/tend">Code</a>
      </nav>
    </div>
  </header>
  <main>${content}</main>
  <footer><div class="wrap">${wordmark}<a href="/docs/">Docs</a><a href="https://github.com/brianjmeier/tend">GitHub</a></div></footer>
</body>
</html>
`;
};
