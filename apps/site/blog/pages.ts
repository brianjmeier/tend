import { arrow, frame, text } from "../frame";
import * as whenAPullRequestGoesBack from "./when-a-pull-request-goes-back";

type Post = {
  readonly slug: string;
  /** The day it was published, as YYYY-MM-DD. */
  readonly date: string;
  readonly title: string;
  readonly summary: string;
  readonly body: string;
};

/** Newest first. */
export const posts: readonly Post[] = [whenAPullRequestGoesBack];

const styles = '<link rel="stylesheet" href="/blog/blog.css">';
const day = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});
const dated = ({ date }: Post) =>
  `<p class="version"><time datetime="${date}">${day.format(new Date(date))}</time></p>`;

const index = (all: readonly Post[]) => `<div class="intro">
    <h1>Blog</h1>
    <img src="/tendy/standing.png" width="90" height="96" alt="">
  </div>
  <ol class="posts">${all
    .map(
      (post) => `
    <li><a href="/blog/${post.slug}">
      ${dated(post)}
      <h2>${text(post.title)}</h2>
      <p>${text(post.summary)}</p>
      <span class="open">Read the post ${arrow}</span>
    </a></li>`,
    )
    .join("")}
  </ol>`;

const article = (post: Post) => `<article class="page post">
    <header>
      ${dated(post)}
      <h1>${text(post.title)}</h1>
      <p id="summary">${text(post.summary)}</p>
    </header>
    ${post.body}
    <a class="back" href="/blog/">${arrow} All posts</a>
  </article>`;

export const blogPages = (all: readonly Post[]) => {
  const pages = new Map([
    [
      "blog/index.html",
      frame(
        {
          section: "blog",
          path: "/blog/",
          name: "Blog · Tend",
          description: "How we build and check Tend.",
          head: styles,
        },
        index(all),
      ),
    ],
  ]);
  for (const post of all) {
    const file = `blog/${post.slug}/index.html`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(post.slug) || pages.has(file))
      throw Error(`Invalid or repeated post address ${post.slug}`);
    pages.set(
      file,
      frame(
        {
          section: "blog",
          path: `/blog/${post.slug}`,
          name: `${post.title} · Tend`,
          description: post.summary,
          head: styles,
        },
        article(post),
      ),
    );
  }
  return pages;
};
