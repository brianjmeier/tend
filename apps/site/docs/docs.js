/* global LANDED */
(() => {
  "use strict";

  const PAGES = [
    {
      section: "Start here",
      pages: [
        ["ai", "For AI"],
        ["humans", "For Humans"],
      ],
    },
    {
      section: "Using Tend",
      pages: [
        ["install", "Install and first run"],
        ["words", "The words"],
        ["board", "The board, asks and the T key"],
        ["gardens", "Home and gardens"],
        ["phone", "Phone and relay"],
        ["machines", "Machines and the devbox"],
        ["safety", "Safety and secrets"],
        ["fallbacks", "Fallbacks: accounts and models"],
        ["settings", "Settings: ask a Tendy"],
        ["memory", "Memory"],
      ],
    },
    {
      section: "How Tend works",
      pages: [
        ["roles", "Roles"],
        ["toolkits", "Toolkits, tools and listeners"],
        ["flows", "Flows"],
      ],
    },
    {
      section: "Make it yours",
      pages: [
        ["own-toolkit", "Your own toolkit"],
        ["own-role", "Your own role"],
        ["board-parts", "Board parts and your own screens"],
        ["plugins", "Toolkit installs and updates"],
      ],
    },
    {
      section: "Reference",
      pages: [
        ["sdk", "The SDK"],
        ["contributing", "Contributing"],
      ],
    },
    {
      section: "About",
      pages: [
        ["support", "Help and support"],
        ["privacy", "Privacy policy"],
      ],
    },
  ];

  const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="g-copy" viewBox="0 0 16 16"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M10 3V2H2V10H3"/></symbol>
<symbol id="g-search" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></symbol>
<symbol id="g-download" viewBox="0 0 16 16"><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10"/></symbol>
<symbol id="g-code" viewBox="0 0 16 16"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/></symbol>
<symbol id="g-book" viewBox="0 0 16 16"><path d="M3 3h4a1.5 1.5 0 0 1 1 .5 1.5 1.5 0 0 1 1-.5h4v9.5H9a1 1 0 0 0-1 1 1 1 0 0 0-1-1H3z"/><path d="M8 3.5v10"/></symbol>
<symbol id="g-left" viewBox="0 0 16 16"><path d="M10 3.5 5.5 8l4.5 4.5"/></symbol>
<symbol id="g-right" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></symbol>
<symbol id="g-list" viewBox="0 0 16 16"><path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/></symbol>
<symbol id="g-x" viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></symbol>
<symbol id="g-home" viewBox="0 0 16 16"><path d="M2.5 7.5 8 3l5.5 4.5M4 6.5V13h8V6.5"/></symbol>
<symbol id="g-sprout" viewBox="0 0 16 16"><path d="M8 14V8"/><path d="M8 8C8 5 6 3.5 3 3.5 3 6.5 5 8 8 8Z"/><path d="M8 8c0-3 2-4.5 5-4.5 0 3-2 4.5-5 4.5Z"/></symbol>
<symbol id="g-phone" viewBox="0 0 16 16"><rect x="4.5" y="1.5" width="7" height="13" rx="1.5"/><path d="M7 12.5h2"/></symbol>
</svg>`;

  const landed = (ticket) => LANDED[ticket] === true;
  for (const el of document.querySelectorAll("[data-waits]"))
    if (landed(el.dataset.waits)) el.dataset.landed = "";
  for (const el of document.querySelectorAll("[data-until]"))
    if (landed(el.dataset.until)) el.dataset.landed = "";

  document.body.insertAdjacentHTML("afterbegin", SPRITE);

  for (const button of document.querySelectorAll("[data-skill]")) {
    button.addEventListener("click", async () => {
      const label = button.querySelector("span");
      try {
        await navigator.clipboard.writeText(
          button.closest("article").querySelector("pre").textContent,
        );
        label.textContent = "Copied";
      } catch {
        label.textContent = "Open SKILL.md to copy";
      }
      setTimeout(() => {
        label.textContent = "Copy skill";
      }, 3000);
    });
  }

  const here = document.body.dataset.page;
  const flat = PAGES.flatMap((group) => group.pages);
  const at = flat.findIndex(([slug]) => slug === here);

  const glyph = (name) => `<svg class="g"><use href="#g-${name}"/></svg>`;
  const escape = (text) =>
    text.replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  const sidebar = document.querySelector(".sidebar");
  if (sidebar !== null) {
    const groups = PAGES.map((group) => {
      const items = group.pages
        .map(
          ([slug, title]) =>
            `<li><a href="${slug}.html"${slug === here ? ' aria-current="page"' : ""}>${escape(title)}</a></li>`,
        )
        .join("");
      return `<section data-group><h2>${escape(group.section)}</h2><ol>${items}</ol></section>`;
    }).join("");
    sidebar.innerHTML = `<div class="grip"><span>Pages</span><button type="button" class="pages-press" data-close>${glyph("x")}Close</button></div>
<label class="find">${glyph("search")}<input type="search" placeholder="Find a page" aria-label="Find a page" autocomplete="off"></label>
${groups}<p class="none" hidden>No page has that in its title.</p>`;

    const input = sidebar.querySelector("input");
    const none = sidebar.querySelector(".none");
    input.addEventListener("input", () => {
      const words = input.value
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      let shown = 0;
      for (const group of sidebar.querySelectorAll("[data-group]")) {
        let inGroup = 0;
        for (const item of group.querySelectorAll("li")) {
          const title = item.textContent.toLowerCase();
          const keep = words.every((word) => title.includes(word));
          item.hidden = !keep;
          if (keep) inGroup += 1;
        }
        group.hidden = inGroup === 0;
        shown += inGroup;
      }
      none.hidden = shown > 0;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const first = [...sidebar.querySelectorAll("li")].find(
        (item) => !item.hidden,
      );
      if (first !== undefined)
        window.location.href = first.querySelector("a").href;
    });

    const open = () => {
      document.body.dataset.sheet = "";
      input.focus();
    };
    const close = () => {
      delete document.body.dataset.sheet;
      document.querySelector(".site-nav [data-open]")?.focus();
    };
    const nav = document.querySelector(".site-nav");
    if (nav !== null)
      nav.insertAdjacentHTML(
        "afterbegin",
        `<button type="button" class="pages-press" data-open aria-label="Show the pages">${glyph("list")}Pages</button>`,
      );
    document.querySelector("[data-open]")?.addEventListener("click", open);
    sidebar.querySelector("[data-close]").addEventListener("click", close);
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div class="scrim" data-scrim></div>',
    );
    document.querySelector("[data-scrim]").addEventListener("click", close);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && document.body.dataset.sheet !== undefined)
        close();
    });
  }

  const page = document.querySelector(".page");
  if (page !== null && at !== -1) {
    const before = flat[at - 1];
    const after = flat[at + 1];
    const link = (pair, kind) =>
      pair === undefined
        ? ""
        : `<a class="${kind}" href="${pair[0]}.html"><span>${kind === "prev" ? `${glyph("left")}Before` : `Next${glyph("right")}`}</span><b>${escape(pair[1])}</b></a>`;
    page.insertAdjacentHTML(
      "beforeend",
      `<nav class="turns" aria-label="Before and next">${link(before, "prev")}${link(after, "next")}</nav>`,
    );
  }
})();
