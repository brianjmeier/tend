import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Corner Shop</title>
    <link rel="stylesheet" href="/src/shop.css" />
  </head>
  <body>
    <h1>Corner Shop</h1>
    <button id="menu" aria-expanded="false">Menu</button>
    <nav id="links" hidden>
      <a href="#mugs">Mugs</a>
      <a href="#tea">Tea</a>
      <a href="#bowls">Bowls</a>
    </nav>
    <p id="delivery"></p>
    <ul id="items"></ul>
    <p id="subtotal"></p>
    <p id="shipping"></p>
    <p id="total"></p>
    <label for="postcode">Postcode</label>
    <input id="postcode" value="bs1 4dj" />
    <p id="postcode-note"></p>
    <label for="dark">Dark mode</label>
    <input id="dark" type="checkbox" />
    <button id="pay">Pay</button>
    <p id="status"></p>
    <script type="module" src="/src/shop.js"></script>
  </body>
</html>
`;

const CART = `export const subtotal = (items) =>
  items.reduce((sum, item) => sum + item.price * item.count, 0);

export const shipping = (items) =>
  items.length === 0 || subtotal(items) >= 50 ? 0 : 4.5;

export const total = (items) => subtotal(items) + shipping(items);

export const money = (amount) => "£" + amount.toFixed(2);

/** What a parcel costs to send, by its weight in kilos, to the nearest penny. */
export const parcelRate = (kilos) => Number((kilos * 2.675).toFixed(2));
`;

const CART_TEST = `import { expect, test } from "bun:test";
import { money, shipping, subtotal, total } from "./cart.js";

const MUG = { id: "mug", name: "Blue mug", price: 12, count: 2 };
const TEA = { id: "tea", name: "Green tea", price: 8.5, count: 1 };

test("adds up what is in the cart", () => {
  expect(subtotal([MUG, TEA])).toBe(32.5);
  expect(total([MUG, TEA])).toBe(37);
  expect(total([TEA])).toBe(13);
});

test("ships free from fifty pounds, and an empty cart costs nothing", () => {
  expect(shipping([{ ...MUG, count: 5 }])).toBe(0);
  expect(total([])).toBe(0);
});

test("writes money with two decimals", () => {
  expect(money(37)).toBe("£37.00");
});
`;

const SHOP = `import { money, shipping, subtotal, total } from "./cart.js";

const items = [
  { id: "mug", name: "Blue mug", price: 12, count: 2 },
  { id: "tea", name: "Green tea", price: 8.5, count: 1 },
  { id: "bowl", name: "Soup bowl", price: 9, count: 1 },
];
const delivery = { day: "Thursday", from: "Bristol" };
const saved = { dark: false };

const at = (id) => document.getElementById(id);

const drawTotals = () => {
  at("subtotal").textContent = "Subtotal " + money(subtotal(items));
  at("shipping").textContent = "Shipping " + money(shipping(items));
  at("total").textContent = "Total " + money(total(items));
};

const remove = (id) => {
  items.splice(
    items.findIndex((item) => item.id === id),
    1,
  );
  drawItems();
  drawTotals();
};

const recount = (item, count) => {
  item.count = Number(count);
  drawTotals();
};

const drawItems = () => {
  at("items").replaceChildren(
    ...items.map((item) => {
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = item.name + " " + money(item.price);
      const count = document.createElement("input");
      count.id = "count-" + item.id;
      count.setAttribute("aria-label", item.name + " quantity");
      count.value = String(item.count);
      count.addEventListener("change", () => recount(item, count.value));
      const button = document.createElement("button");
      button.id = "remove-" + item.id;
      button.setAttribute("aria-label", "Remove " + item.name);
      button.textContent = "Remove";
      button.addEventListener("click", () => remove(item.id));
      row.append(name, count, button);
      return row;
    }),
  );
};

const isPostcode = (words) =>
  /^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$/i.test(words.trim());

const checkPostcode = () => {
  at("postcode-note").textContent = isPostcode(at("postcode").value)
    ? ""
    : "This postcode is not valid";
};

const drawDark = () => {
  at("dark").checked = saved.dark;
  document.body.className = saved.dark ? "dark" : "";
};

at("delivery").textContent =
  "Delivery on " + delivery.day + " from " + delivery.from;
at("postcode").addEventListener("change", checkPostcode);
at("dark").addEventListener("change", () => {
  saved.dark = at("dark").checked;
  drawDark();
});
at("menu").addEventListener("click", () => {
  const isOpen = at("links").hidden;
  at("links").hidden = !isOpen;
  at("menu").setAttribute("aria-expanded", String(isOpen));
});
at("pay").addEventListener("click", () => {
  const postcode = at("postcode").value.trim().toUpperCase();
  at("status").textContent =
    "Thank you. We send " + items.length + " things to " + postcode + ".";
});

drawItems();
drawTotals();
checkPostcode();
drawDark();
`;

const CSS = `body { font: 16px/1.5 system-ui; margin: 2rem; }
body.dark { background: #111; color: #eee; }
#postcode-note { color: #b00020; }
#total { font-weight: 600; }
`;

const README = `# Corner Shop

A one page shop. No build step and nothing to install.

    bun run dev    serves the page on port 5173 and reloads it on a change
    bun test       tests the sums in src/cart.js

The page is index.html, and src/shop.js draws the cart into it. You will
recieve orders by mail.
`;

const SERVE = `const TYPES = { html: "text/html", js: "text/javascript", css: "text/css" };

const server = Bun.serve({
  port: Number(process.env.PORT ?? 5173),
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const path = pathname === "/" ? "/index.html" : pathname;
    const file = Bun.file("." + path);
    if (path.includes("..") || !(await file.exists()))
      return new Response("Not found", { status: 404 });
    return new Response(file, {
      headers: { "content-type": TYPES[path.split(".").at(-1)] ?? "text/plain" },
    });
  },
});
console.log("http://localhost:" + server.port);
`;

const FILES: { readonly [path: string]: string } = {
  "README.md": README,
  "contact.txt": "Corner Shop\n12 Mill Lane, Bristol\nPhone 555-0121\n",
  "index.html": PAGE,
  "package.json": `${JSON.stringify(
    {
      name: "corner-shop",
      private: true,
      type: "module",
      scripts: { dev: "bun serve.js", test: "bun test" },
    },
    null,
    2,
  )}\n`,
  "serve.js": SERVE,
  "src/cart.js": CART,
  "src/cart.test.js": CART_TEST,
  "src/shop.css": CSS,
  "src/shop.js": SHOP,
};

type Fault = {
  readonly was: string;
  readonly is: string;
};
/** What is planted in src/shop.js. The sums stay right, and so do the tests. */
export const FAULTS = {
  none: { was: "", is: "" },
  remove: {
    was: `  drawItems();
  drawTotals();
};

const recount`,
    is: `  drawItems();
};

const recount`,
  },
  pay: {
    was: `at("postcode").value.trim().toUpperCase()`,
    is: `at("post-code").value.trim().toUpperCase()`,
  },
  label: { was: `day: "Thursday"`, is: `date: "Thursday"` },
  quantity: {
    was: "item.count = Number(count)",
    is: "item.count += Number(count)",
  },
  postcode: { was: `[A-Z]{2}$/i.test`, is: `[A-Z]{2}$/.test` },
  dark: { was: `  saved.dark = at("dark").checked;\n`, is: "" },
  menu: { was: `  at("links").hidden = !isOpen;\n`, is: "" },
} as const satisfies { readonly [name: string]: Fault };
export type FaultName = keyof typeof FAULTS;

export const shopFiles = (fault: FaultName): typeof FILES => {
  const { was, is } = FAULTS[fault];
  if (!SHOP.includes(was)) throw new Error("Nowhere to plant " + fault);
  return { ...FILES, "src/shop.js": SHOP.replace(was, is) };
};

/** Makes the worktree a Builder stands in, on a branch of its own. */
export const plantShop = (folder: string, fault: FaultName): void => {
  for (const [path, words] of Object.entries(shopFiles(fault))) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), words);
  }
  const git = (...args: string[]) => {
    const ran = Bun.spawnSync(["git", ...args], {
      cwd: folder,
      env: { PATH: process.env.PATH!, HOME: folder, GIT_CONFIG_NOSYSTEM: "1" },
    });
    if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Corner Shop");
  git("config", "user.email", "shop@example.com");
  git("add", ".");
  git("commit", "-qm", "Draw the cart and its total");
  git("checkout", "-qb", "tend/corner-shop");
};
