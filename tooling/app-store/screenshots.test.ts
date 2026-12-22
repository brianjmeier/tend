import { expect, test } from "bun:test";
import {
  captures,
  placeScreenshots,
  stageScreenshots,
  uploadParts,
} from "./screenshots";

const part = (offset: number, length: number) => ({
  offset,
  length,
  method: "PUT",
  url: "https://store.example/upload",
  requestHeaders: [{ name: "Content-Type", value: "application/octet-stream" }],
});

test("all three display sizes have five RGB screenshots with distinct contents", () => {
  const images = captures();
  expect(images.map((s) => s.pictures.length)).toEqual([5, 5, 5]);
  expect(
    new Set(images.flatMap((s) => s.pictures.map((p) => p.reference))).size,
  ).toBe(15);
});

test("send only the specified ranges and upload headers, in order", async () => {
  const received: string[] = [];
  const send = async (url: RequestInfo | URL, options?: RequestInit) => {
    expect(String(url)).toBe("https://store.example/upload");
    expect(options?.redirect).toBe("error");
    expect([...new Headers(options?.headers).keys()]).toEqual(["content-type"]);
    received.push(await new Response(options?.body).text());
    return new Response(null, { status: 200 });
  };
  const bytes = Buffer.from("abcdefgh");
  await uploadParts(bytes, [part(4, 4), part(0, 4)], send);
  expect(received).toEqual(["abcd", "efgh"]);
  await expect(uploadParts(bytes, [part(1, 7)], send)).rejects.toThrow("range");
  await expect(uploadParts(bytes, [part(0, 7)], send)).rejects.toThrow(
    "Incomplete",
  );
});

test("the library accepts three sizes and reuses the exact uploads", async () => {
  const saved = new Map<
    string,
    { id: string; attributes: Record<string, unknown> }
  >();
  const pictures = captures();
  let sent = 0;
  const api = {
    app: async () => "6847770979",
    async list<T>(path: string, fields?: Record<string, string>) {
      expect(path).toBe("appAssetLibraries/test/images");
      const file = saved.get(fields!["filter[referenceName]"]!);
      return (file ? [file] : []) as T[];
    },
    async request(method: string, path: string, payload?: object) {
      if (path.endsWith("/assetLibrary")) return { data: { id: "test" } };
      if (path.startsWith("appAssetLibraryRefData?"))
        return {
          data: [
            {
              attributes: {
                placementTypes: [
                  {
                    placementTypeId: "APP_SCREENSHOT",
                    specMappings: pictures.map((s) => ({
                      placementGroupId: s.display,
                      specs: [s.display],
                    })),
                  },
                ],
              },
            },
          ],
        };
      if (method === "POST") {
        const { attributes } = payload as {
          attributes: { referenceName: string; fileSize: number };
        };
        const set = pictures.find((s) =>
          s.pictures.some((p) => p.reference === attributes.referenceName),
        )!;
        const file = {
          id: attributes.referenceName,
          attributes: {
            ...attributes,
            state: "AWAITING_UPLOAD",
            uploadOperations: [part(0, attributes.fileSize)],
            specId: set.display,
            imageAsset: { width: set.width, height: set.height },
          },
        };
        saved.set(file.id, file);
        return { data: file };
      }
      const file = saved.get(path.split("/")[1]!)!;
      if (method === "PATCH") file.attributes.state = "COMPLETE";
      return { data: file };
    },
  };
  const send = async () => {
    sent++;
    return new Response(null, { status: 200 });
  };
  const work = { send, now: () => 0, pause: async () => {} };
  const first = await stageScreenshots(api, work);
  expect(first.map((s) => s.ids.length)).toEqual([5, 5, 5]);
  expect(await stageScreenshots(api, work)).toEqual(first);
  expect(sent).toBe(15);
  await expect(
    stageScreenshots({ ...api, app: async () => "other" }, work),
  ).rejects.toThrow("Expected Tend");
});

const groups = ["phone", "pad"].map((group) => ({
  group,
  ids: ["1", "2"].map((n) => group + n),
}));
type Placed = {
  id: string;
  attributes: {
    placementGroup: string;
    state?: string;
    stateDetails?: { code: string }[] | null;
  };
  relationships: { image: { data: { id: string } } };
};
const placement = (group: string, id: string, image: string): Placed => ({
  id,
  attributes: { placementGroup: group, state },
  relationships: { image: { data: { id: image } } },
});
// `told` is what Apple answers about the draft's placements once it has been
// asked `reads` times after the first replacement was made.
type Told = (rows: Placed[], reads: number) => Placed[];
const fixture = (told: Told = (rows) => rows) => {
  const live = groups.map(({ group }) =>
    placement(group, "live" + group, "original" + group),
  );
  const draft = live.map((p) => ({ ...p, id: "copy" + p.id }));
  const writes: string[] = [];
  const pauses: number[] = [];
  let failed = false;
  let time = 0;
  let reads = 0;
  const api = {
    app: async () => "6847770979",
    async list<T>(path: string, fields?: Record<string, string>) {
      const own = path.includes("/live/");
      const rows = (own ? live : draft).filter(
        (p) =>
          p.attributes.placementGroup === fields?.["filter[placementGroup]"],
      );
      if (own || !rows.some((p) => p.id.startsWith("new"))) return rows as T[];
      return told(rows, ++reads) as T[];
    },
    async request(method: string, path: string, payload?: object) {
      writes.push(method + " " + path);
      if (method === "DELETE") {
        expect(draft.filter((p) => p.id.startsWith("new"))).toHaveLength(4);
        const index = draft.findIndex((p) => p.id === path.split("/")[1]);
        if (index < 0) throw new Error("Never remove a live image");
        draft.splice(index, 1);
        return {};
      }
      const data = payload as {
        attributes: { placementGroup: string };
        relationships: {
          image: { data: { id: string } };
          orderedPlacements: { data: { id: string }[] };
        };
      };
      if (path === "appAssetLibraryPlacementOrderingRequests") {
        const order = data.relationships.orderedPlacements.data.map(
          (m) => m.id,
        );
        draft.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        return {};
      }
      const image = data.relationships.image.data.id;
      if (failed && image === "pad2") throw new Error("interrupted");
      const row = placement(
        data.attributes.placementGroup,
        "new" + image,
        image,
        fresh,
      );
      draft.unshift(row);
      return { data: row };
    },
  };
  return {
    writes,
    pauses,
    draft,
    live,
    waited: () => at,
    run: (interrupt = false) => {
      failed = interrupt;
      return placeScreenshots(api, "live", "draft", groups, {
        send: fetch,
        now: () => time,
        pause: async (ms) => {
          pauses.push(ms);
          time += ms;
        },
      });
    },
  };
};
const inState =
  (state: string | undefined, details?: string): Told =>
  (rows) =>
    rows.map((p) =>
      p.id.startsWith("new")
        ? {
            ...p,
            attributes: {
              ...p.attributes,
              state,
              stateDetails: details ? [{ code: details }] : null,
            },
          }
        : p,
    );
const problem = (run: Promise<unknown>) =>
  run.then(
    () => "",
    (error: Error) => error.message,
  );
test("a failed placement preserves both inherited groups, then retry orders each set exactly once", async () => {
  const { run, writes, live, draft } = fixture();
  await expect(run(true)).rejects.toThrow("interrupted");
  expect(writes.some((w) => w.startsWith("DELETE"))).toBeFalse();
  await run();
  const count = writes.length;
  await run();
  expect(writes.length).toBe(count);
  expect(live).toHaveLength(2);
  for (const { group, ids } of groups)
    expect(
      draft
        .filter((p) => p.attributes.placementGroup === group)
        .map((p) => p.relationships.image.data.id),
    ).toEqual(ids);
});
test("leave independent changes to the draft alone", async () => {
  const { run, draft, writes } = fixture();
  draft.push(placement("phone", "another", "personal"));
  await expect(run()).rejects.toThrow("Unexpected draft");
  expect(writes).toEqual([]);
});

test("inherited screenshots stay until Apple has processed every replacement and lists all of them", async () => {
  for (const slow of [
    inState("ASSET_PROCESSING"),
    ((rows) => rows.slice(1)) satisfies Told,
  ]) {
    const { run, writes, pauses, draft } = fixture((rows, reads) =>
      reads < 4 ? slow(rows, reads) : rows,
    );
    await run();
    expect(pauses).toHaveLength(3);
    expect(writes.filter((w) => w.startsWith("DELETE"))).toHaveLength(2);
    expect(draft).toHaveLength(4);
  }
});

test("a state Apple does not document is never taken as confirmed, and the error names it with every count", async () => {
  for (const [state, said] of [
    ["ACTIVE", "2 ACTIVE"],
    [undefined, "2 with no state"],
  ] as const) {
    const { run, writes, pauses } = fixture(inState(state));
    const message = await problem(run());
    expect(message).toContain("Apple has not confirmed placements for phone");
    expect(message).toContain("after 120 seconds");
    expect(message).toContain("Expected 2 to keep and 1 to remove");
    expect(message).toContain("Apple returned 3");
    expect(message).toContain(`to keep: ${said}`);
    expect(message).toContain("to remove: 1 PARENT_PREPARE_FOR_SUBMISSION");
    if (state) expect(message).toContain("Apple does not document ACTIVE");
    else expect(message).not.toContain("does not document");
    expect(pauses.reduce((sum, ms) => sum + ms, 0)).toBe(120000);
    expect(writes.some((w) => w.startsWith("DELETE"))).toBeFalse();
  }
});

test("a placement that failed or already left for review stops at once with Apple's reason", async () => {
  for (const state of [
    "FAILED",
    "PARENT_WAITING_FOR_REVIEW",
    "PARENT_IN_REVIEW",
    "PARENT_APPROVED",
  ]) {
    const { run, writes, pauses } = fixture(inState(state, "WRONG_SIZE"));
    const message = await problem(run());
    expect(message).toContain(`to keep: 2 ${state} (WRONG_SIZE)`);
    expect(pauses).toEqual([]);
    expect(writes.some((w) => w.startsWith("DELETE"))).toBeFalse();
  }
});

test("a placement showing another image, or one nobody made, is never confirmed", async () => {
  const other = fixture((rows) =>
    rows.map((p) =>
      p.id === "newphone2" ? placement("phone", p.id, "phone1") : p,
    ),
  );
  expect(await problem(other.run())).toContain(
    "to keep: 1 with another image, 1 PARENT_PREPARE_FOR_SUBMISSION",
  );
  const extra = fixture((rows) => [
    ...rows,
    placement("phone", "stranger", "personal"),
  ]);
  expect(await problem(extra.run())).toContain("Apple returned 4");
  expect(extra.pauses).toEqual([]);
  for (const { writes } of [other, extra])
    expect(writes.some((w) => w.startsWith("DELETE"))).toBeFalse();
});
