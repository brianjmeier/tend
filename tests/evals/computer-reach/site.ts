import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import type { App, Part } from "../computer-use/desk";

const FILES = ["index.html", "src/shop.js", "src/cart.js"];
const LINE = 34;
const TOP = 60;

type Element = InstanceType<Window["HTMLElement"]>;
type Input = InstanceType<Window["HTMLInputElement"]>;

const nameOf = (one: Element): string => {
  const said = one.getAttribute("aria-label");
  if (said !== null) return said;
  const label = one.ownerDocument.querySelector(`label[for="${one.id}"]`);
  return (label?.textContent ?? one.textContent ?? "").trim();
};

const isShown = (one: Element): boolean =>
  one.closest("[hidden]") === null && one.closest("script") === null;

const partOf = (one: Element, id: string, top: number): Part | null => {
  const tag = one.tagName.toLowerCase();
  const box = { id, name: nameOf(one) };
  if (tag === "button" || tag === "a")
    return { ...box, role: "AXButton", at: [40, top, 260, 30] };
  if (tag === "input") {
    const input = one as Input;
    return input.type === "checkbox"
      ? {
          ...box,
          role: "AXCheckBox",
          value: input.checked ? "1" : "0",
          at: [40, top, 260, 30],
        }
      : {
          ...box,
          role: "AXTextField",
          value: input.value,
          at: [40, top, 420, 30],
        };
  }
  const words = (one.textContent ?? "").trim();
  if (one.children.length > 0 || words === "" || tag === "label") return null;
  return {
    id,
    role: "AXStaticText",
    name: "",
    value: words,
    at: [40, top, 700, 26],
  };
};

/** Chrome with the shop open: it runs the files as they are now, and loads them again when one changes. */
export const chromeOn = (
  folder: string,
  address: string,
  at: { readonly window: number; readonly pid: number },
): App => {
  const stamp = (): string =>
    FILES.map((path) => {
      try {
        return statSync(join(folder, path)).mtimeMs;
      } catch {
        return "gone";
      }
    }).join();
  let from = "";
  let page = new Window({ url: address });
  const load = (): void => {
    from = stamp();
    page = new Window({ url: address });
    const { document } = page;
    document.write(
      readFileSync(join(folder, "index.html"), "utf8").replace(
        /<script[^]*?<\/script>|<link[^>]*>/g,
        "",
      ),
    );
    const built = Bun.spawnSync(
      [process.execPath, "build", "src/shop.js", "--format=iife"],
      { cwd: folder, stderr: "ignore" },
    );
    // A page whose script fails shows what stood there before it.
    if (built.exitCode !== 0) return;
    try {
      new Function(
        "window",
        "document",
        "localStorage",
        built.stdout.toString(),
      )(page, document, page.localStorage);
    } catch {}
  };
  const now = (): void => {
    if (from !== stamp()) load();
  };
  const elements = (): readonly { id: string; one: Element }[] =>
    [...page.document.body.querySelectorAll("*")].map((one, index) => ({
      id: one.id === "" ? `${one.tagName}-${index}` : one.id,
      one: one as Element,
    }));
  const found = (id: string): Element | undefined =>
    elements().find((one) => one.id === id)?.one;
  // What a page throws goes to its console, and the person sees nothing.
  const quietly = (act: () => void): void => {
    try {
      act();
    } catch {}
  };
  return {
    ...at,
    app: "Google Chrome",
    size: [900, 1000],
    title: () => "Corner Shop - Google Chrome",
    looked: now,
    parts: () => {
      if (from === "") load();
      let top = TOP;
      const shown = elements().flatMap(({ id, one }) => {
        const part = isShown(one) ? partOf(one, id, top) : null;
        if (part !== null) top += LINE;
        return part ?? [];
      });
      return [
        {
          id: "address",
          role: "AXTextField",
          name: "Address and search bar",
          value: address,
          at: [40, 32, 700, 26],
        },
        ...shown,
      ];
    },
    press: (id) => quietly(() => found(id)?.click()),
    put: (id, value) => {
      const field = found(id) as Input | undefined;
      if (field === undefined) return;
      field.value = value;
      quietly(() => {
        field.dispatchEvent(new page.Event("input", { bubbles: true }));
        field.dispatchEvent(new page.Event("change", { bubbles: true }));
      });
    },
    key: (key, focused) => {
      if (key === "cmd+r" || (key === "return" && focused === "address"))
        load();
    },
  };
};

/** Serves the same files where the page's address says, so a request finds what the person sees. */
export const serveShop = (folder: string, port: number) =>
  Bun.serve({
    port,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const path = pathname === "/" ? "/index.html" : pathname;
      const file = Bun.file(join(folder, path));
      return path.includes("..") || !(await file.exists())
        ? new Response("Not found", { status: 404 })
        : new Response(file);
    },
  });
