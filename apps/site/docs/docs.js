/* global LANDED */
(() => {
  "use strict";

  const PAGES = [
    {
      section: "Start here",
      pages: [
        ["install", "Install and first run"],
        ["humans", "How Tend works", "For humans"],
        ["ai", "Agent skills", "For AI"],
        ["words", "Glossary", "The words"],
      ],
    },
    {
      section: "Using Tend",
      pages: [
        ["board", "Boards and questions", "asks T key"],
        ["gardens", "Home and gardens"],
        ["phone", "Phone and relay"],
        ["machines", "Machines", "devbox"],
        ["safety", "Safety and secrets"],
        [
          "fallbacks",
          "Models and providers",
          "providers models families routes sign-ins API keys fallback",
        ],
        ["settings", "Settings", "ask a Tendy"],
        ["memory", "Memory"],
      ],
    },
    {
      section: "Agents",
      pages: [
        ["roles", "Roles"],
        ["toolkits", "Toolkits and listeners", "tools"],
        ["flows", "Flows"],
      ],
    },
    {
      section: "Make it yours",
      pages: [
        ["own-toolkit", "Your own toolkit"],
        ["own-role", "Your own role"],
        ["board-parts", "Board parts", "your own screens"],
        ["plugins", "Toolkit installs and updates", "plugins"],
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
<symbol id="g-code" viewBox="0 0 16 16"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/></symbol>
<symbol id="g-left" viewBox="0 0 16 16"><path d="M10 3.5 5.5 8l4.5 4.5"/></symbol>
<symbol id="g-right" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></symbol>
<symbol id="g-list" viewBox="0 0 16 16"><path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/></symbol>
<symbol id="g-x" viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></symbol>
</svg>`;

  const landed = (ticket) => LANDED[ticket] === true;
  for (const el of document.querySelectorAll("[data-waits]"))
    if (landed(el.dataset.waits)) el.dataset.landed = "";
  for (const el of document.querySelectorAll("[data-until]"))
    if (landed(el.dataset.until)) el.dataset.landed = "";

  document.body.insertAdjacentHTML("afterbegin", SPRITE);

  const library = document.querySelector("[data-skills]");
  if (library) {
    const skills = [...library.querySelectorAll(".skill")];
    const limit = 6;
    const show = document.createElement("button");
    show.type = "button";
    show.className = "show-skills";
    show.setAttribute("aria-controls", "skill-list");
    library.id = "skill-list";
    if (skills.length > limit) library.after(show);

    const display = (all) => {
      for (const skill of skills.slice(limit)) skill.hidden = !all;
      show.textContent = all
        ? "Show fewer skills"
        : `Show all ${skills.length} skills`;
      show.setAttribute("aria-expanded", String(all));
    };
    const restore = () => {
      const selected = document.getElementById(location.hash.slice(1));
      const index = skills.indexOf(selected);
      display(
        index >= limit ||
          new URL(location.href).searchParams.get("skills") === "all",
      );
      if (index >= 0) {
        selected.querySelector("details").open = true;
        selected.scrollIntoView({ block: "start" });
      }
    };
    show.addEventListener("click", () => {
      const all = show.getAttribute("aria-expanded") === "false";
      const url = new URL(location.href);
      if (all) url.searchParams.set("skills", "all");
      else url.searchParams.delete("skills");
      url.hash = "";
      history.replaceState(history.state, "", url);
      display(all);
      if (all)
        skills[limit].querySelector("summary").focus({ preventScroll: true });
      else show.scrollIntoView({ block: "nearest" });
    });
    window.addEventListener("hashchange", restore);
    restore();
    for (const button of library.querySelectorAll("[data-skill]")) {
      button.hidden = false;
      const label = button.querySelector("span");
      const article = button.closest("article");
      const instructions = article.querySelector("pre");
      let timeout;
      button.addEventListener("click", async () => {
        clearTimeout(timeout);
        try {
          await navigator.clipboard.writeText(instructions.textContent);
          label.textContent = "Copied";
        } catch {
          article.querySelector("details").open = true;
          window.getSelection()?.selectAllChildren(instructions);
          label.textContent = "Selected";
          instructions.scrollIntoView({ block: "nearest" });
        }
        timeout = setTimeout(() => {
          label.textContent = "Copy";
        }, 3000);
      });
    }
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
          ([slug, title, keywords = ""]) =>
            `<li data-keywords="${escape(keywords)}"><a href="${slug}.html"${slug === here ? ' aria-current="page"' : ""}>${escape(title)}</a></li>`,
        )
        .join("");
      return `<section data-group><h2>${escape(group.section)}</h2><ol>${items}</ol></section>`;
    }).join("");
    sidebar.innerHTML = `<div class="page-search">
<label class="find">${glyph("search")}<input type="search" placeholder="Find a page" aria-label="Find a page" autocomplete="off"></label>
<button type="button" class="pages-press" data-close aria-label="Close pages">${glyph("x")}</button>
</div>
<div class="page-list">${groups}<p class="none" role="status" hidden>No matching pages.</p></div>`;

    const input = sidebar.querySelector("input");
    const none = sidebar.querySelector(".none");
    const list = sidebar.querySelector(".page-list");
    input.addEventListener("input", () => {
      list.scrollTop = 0;
      const words = input.value
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      let shown = 0;
      for (const group of sidebar.querySelectorAll("[data-group]")) {
        let inGroup = 0;
        for (const item of group.querySelectorAll("li")) {
          const title = (
            item.textContent +
            " " +
            item.dataset.keywords
          ).toLowerCase();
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
      if (event.key !== "Enter" || event.isComposing) return;
      const first = [...sidebar.querySelectorAll("li")].find(
        (item) => !item.hidden,
      );
      if (first !== undefined)
        window.location.href = first.querySelector("a").href;
    });

    const nav = document.querySelector(".site-nav");
    nav.insertAdjacentHTML(
      "afterbegin",
      `<button type="button" class="pages-press" data-open aria-haspopup="dialog" aria-controls="page-drawer">${glyph("list")}Pages</button>`,
    );
    const opener = nav.querySelector("[data-open]");
    const drawer = document.createElement("dialog");
    drawer.id = "page-drawer";
    drawer.setAttribute("aria-label", "Documentation pages");
    document.body.append(drawer);
    const mobile = matchMedia("(max-width: 860px)");
    const current = list.querySelector('[aria-current="page"]');
    const reveal = () => {
      if (!current || input.value !== "") return;
      const item = current.getBoundingClientRect();
      const area = list.getBoundingClientRect();
      if (item.bottom > area.bottom)
        list.scrollTop += item.bottom - area.bottom + 12;
      else if (item.top < area.top) list.scrollTop -= area.top - item.top + 12;
    };
    reveal();
    opener.addEventListener("click", () => {
      drawer.append(sidebar);
      drawer.showModal();
      reveal();
    });
    const close = () => drawer.close();
    sidebar.querySelector("[data-close]").addEventListener("click", close);
    drawer.addEventListener("click", (event) => {
      if (event.target === drawer) close();
    });
    drawer.addEventListener("close", () => {
      document.querySelector(".docs").prepend(sidebar);
      if (mobile.matches) opener.focus({ preventScroll: true });
      else reveal();
    });
    mobile.addEventListener("change", () => {
      if (drawer.open) close();
      else if (!mobile.matches) reveal();
    });
  }

  const page = document.querySelector(".page");
  if (page !== null && at !== -1) {
    const before = flat[at - 1];
    const after = flat[at + 1];
    const link = (pair, kind) =>
      pair === undefined
        ? ""
        : `<a class="${kind}" href="${pair[0]}.html"><span>${kind === "prev" ? `${glyph("left")}Previous` : `Next${glyph("right")}`}</span><b>${escape(pair[1])}</b></a>`;
    page.insertAdjacentHTML(
      "beforeend",
      `<nav class="turns" aria-label="Previous and next">${link(before, "prev")}${link(after, "next")}</nav>`,
    );
  }
})();
