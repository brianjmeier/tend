import { expect, test } from "bun:test";

import type { HomeSees, Overlay, ScreenRead } from "./index";
import { sightsOn } from "./sights";

const NOTES = { bundle: "com.example.notes", team: "HARBOUR" };
const MAIL = { bundle: "com.example.mail", team: "HARBOUR" };

const NOTES_READ: ScreenRead = {
  kind: "seen",
  fingerprint: "AAAA",
  app: "Notes",
  title: "Shopping",
  text: "oat milk",
  of: [NOTES, MAIL],
  pid: 70,
};
const NOTES_SEEN = { app: "Notes", title: "Shopping", text: "oat milk" };
const NAME_ONLY = { app: "Notes", title: "", text: "" };

const seeing = (reads: ScreenRead = NOTES_READ) => {
  let sees: HomeSees | null = { allowed: [NOTES, MAIL], exclude: ["Vault"] };
  let still = true;
  let meanwhile = (): void => {};
  const asked: unknown[] = [];
  const overlay: Pick<Overlay, "glance" | "still"> = {
    glance: async (given) => {
      asked.push(given);
      meanwhile();
      return { kind: "read", answer: reads };
    },
    still: async (given, pid) => {
      asked.push([given, pid]);
      return { kind: "read", answer: { still } };
    },
  };
  const did: string[] = [];
  const sights = sightsOn({
    overlay,
    sees: () => sees,
    notes: async () => void did.push("noted"),
    forget: async () => void did.push("forgot"),
  });
  return {
    asked,
    did,
    sights,
    sees: (next: HomeSees | null) => {
      sees = next;
    },
    meanwhile: (then: () => void) => {
      meanwhile = then;
    },
    panel: () => {
      still = false;
    },
    glance: async () => {
      const read = await sights.glance(new AbortController().signal);
      if (read.kind !== "read") throw new Error(JSON.stringify(read));
      return read.answer;
    },
    told: (n: number | null) => sights.told(n, new AbortController().signal),
  };
};

test("what is sent of the screen is noted first, and forgotten at once when the person took an app back or left one out while it went", async () => {
  const signal = new AbortController().signal;
  for (const [next, forgets] of [
    [{ allowed: [NOTES, MAIL], exclude: ["Vault"] }, false],
    [{ allowed: [NOTES], exclude: ["Vault"] }, true],
    [{ allowed: [NOTES, MAIL], exclude: ["Vault", "Notes"] }, true],
    [null, true],
  ] as const) {
    const s = seeing();
    const n = numberOf(await s.glance());
    const sent = await s.sights.sending(n, signal, async (seen) => {
      s.did.push(`sent ${seen?.title}`);
      s.sees(next);
      return "said";
    });
    expect([sent, s.did]).toEqual([
      "said",
      ["noted", "sent Shopping", ...(forgets ? ["forgot"] : [])],
    ]);
  }
  const alone = seeing();
  await alone.sights.sending(null, signal, async (seen) => {
    expect(seen).toBeNull();
  });
  expect(alone.did).toEqual([]);
});

const numberOf = (glance: object): number =>
  (glance as { readonly n: number }).n;

test("the helper is given what the person allowed Home now, and the page gets a number and no signature or process", async () => {
  const s = seeing();
  const seen = await s.glance();
  expect(s.asked).toEqual([{ allowed: [NOTES, MAIL], exclude: ["Vault"] }]);
  expect(seen).toEqual({
    kind: "seen",
    fingerprint: "AAAA",
    ...NOTES_SEEN,
    n: numberOf(seen),
  });
  expect(await s.told(numberOf(seen))).toEqual(NOTES_SEEN);
});

test("a reading is judged again by the signatures the helper read: one of an app that was taken back meanwhile is dropped", async () => {
  for (const next of [
    { allowed: [NOTES], exclude: ["Vault"] },
    { allowed: [NOTES, MAIL], exclude: ["Vault", "Notes"] },
    null,
  ]) {
    const s = seeing();
    s.meanwhile(() => s.sees(next));
    expect((await s.glance()).kind).toBe("hidden");
  }
});

test("what waits to be sent goes out without its contents once the app was taken back or a file panel is up", async () => {
  const taken = seeing();
  const first = numberOf(await taken.glance());
  taken.sees({ allowed: [MAIL], exclude: ["Vault"] });
  expect(await taken.told(first)).toEqual(NAME_ONLY);

  const panel = seeing();
  const second = numberOf(await panel.glance());
  panel.panel();
  expect(await panel.told(second)).toEqual(NAME_ONLY);
  expect(panel.asked.at(-1)).toEqual([
    { allowed: [NOTES, MAIL], exclude: ["Vault"] },
    70,
  ]);
});

test("nothing is told, not even a name, once the apps left out changed or cannot be read, nor for a number nobody has", async () => {
  for (const next of [
    { allowed: [NOTES, MAIL], exclude: ["Vault", "Notes"] },
    null,
  ]) {
    const s = seeing();
    const n = numberOf(await s.glance());
    s.sees(next);
    expect(await s.told(n)).toBeNull();
  }
  const s = seeing();
  expect([await s.told(999), await s.told(null)]).toEqual([null, null]);
});

test("an app that is not allowed comes by its name alone, with whether Home may see any app yet", async () => {
  const s = seeing({ kind: "named", app: "Safari" });
  const some = await s.glance();
  expect(some).toEqual({
    kind: "named",
    app: "Safari",
    n: numberOf(some),
    any: true,
  });
  expect(await s.told(numberOf(some))).toEqual({
    app: "Safari",
    title: "",
    text: "",
  });
  s.sees({ allowed: [], exclude: ["Vault"] });
  expect(await s.glance()).toMatchObject({ kind: "named", any: false });
  const hidden = seeing({ kind: "hidden" });
  expect(await hidden.glance()).toEqual({ kind: "hidden", any: true });
});

test("nothing is read while the lists cannot be", async () => {
  const s = seeing();
  s.sees(null);
  expect(await s.sights.glance(new AbortController().signal)).toMatchObject({
    kind: "refused",
  });
  expect(s.asked).toEqual([]);
});
