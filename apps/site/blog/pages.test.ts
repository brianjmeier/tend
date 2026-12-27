import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { releasePages } from "../releases/pages";
import { releases } from "../releases/notes";
import { blogPages, posts } from "./pages";

const post = {
  slug: "one-review-each",
  date: "2026-12-31",
  title: "One <review> each",
  summary: 'What "once" means.',
  body: '<h2 id="start">Start</h2>',
};
const browser = new Window({
  settings: {
    disableJavaScriptEvaluation: true,
    disableJavaScriptFileLoading: true,
    disableCSSFileLoading: true,
  },
});
const read = (html: string) =>
  new browser.DOMParser().parseFromString(html, "text/html");

test("the blog lists posts in order and each opens at its own address with its day of publication", () => {
  const older = { ...post, slug: "older", date: "2026-01-01" };
  const pages = blogPages([post, older]);
  const hub = read(pages.get("blog/index.html")!);
  expect(
    [...hub.querySelectorAll("main a")].map((a) => a.getAttribute("href")),
  ).toEqual(["/blog/one-review-each", "/blog/older"]);
  const doc = read(pages.get("blog/one-review-each/index.html")!);
  expect(doc.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
    "https://tend.brianmeier.dev/blog/one-review-each",
  );
  expect(doc.querySelector("h1")?.textContent).toBe(post.title);
  expect(doc.querySelector("main review")).toBeNull();
  expect(doc.querySelector('meta[name="description"]')?.content).toBe(
    post.summary,
  );
  expect(doc.querySelector("time")?.textContent).toBe("December 31, 2026");
  expect(
    doc
      .querySelector('.site-nav [href="/blog/"]')
      ?.getAttribute("aria-current"),
  ).toBe("location");
});

test("an address that is unsafe or already taken is refused", () => {
  for (const slug of ["", "../docs", "Two words", "index/html"])
    expect(() => blogPages([{ ...post, slug }])).toThrow();
  expect(() => blogPages([post, post])).toThrow();
});

test("releases and the blog link to each other", () => {
  const pages = [...releasePages(releases), ...blogPages(posts)];
  for (const [, html] of pages)
    for (const href of ["/releases/", "/blog/", "/docs/"])
      expect(
        read(html).querySelector(`.site-nav .keep[href="${href}"]`),
      ).not.toBeNull();
});

test("posts link to code at a fixed commit and to pages this site builds", () => {
  const built = new Map([...releasePages(releases), ...blogPages(posts)]);
  for (const { slug } of posts) {
    const doc = read(built.get(`blog/${slug}/index.html`)!);
    for (const link of doc.querySelectorAll("article a")) {
      const href = link.getAttribute("href")!;
      if (href.startsWith("/"))
        expect(
          built.has(href.slice(1).replace(/\/?$/, "/index.html")),
        ).toBeTrue();
      else expect(href).toStartWith("https://");
      if (href.includes("/blob/"))
        expect(href).toMatch(/\/blob\/[0-9a-f]{40}\//);
    }
  }
});
