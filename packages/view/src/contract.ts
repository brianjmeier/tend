import { describe, expect, test } from "bun:test";

import {
  ask,
  bindsSource,
  CORE_SOURCES,
  gardenBoard,
  decodeWith,
  GARDENER,
  gardenBackyard,
  gardenSnooze,
  machineEntry,
  pageFormat,
  regionOf,
  roleInfo,
  thread,
  view,
  waitingCall,
  whole,
  workState,
  type Decoder,
  type Shape,
  type TendyId,
  type WorkState,
} from "../../protocol/src/index";
import type { Data, Tendy } from "./index";

const LEFT_TO_ITS_TENDY: ReadonlySet<Shape> = new Set<Shape>([
  "canvas",
  "drawing",
]);

const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const expectDecodes = <T>(decoder: Decoder<T>, value: T): void => {
  expect(decodeWith(decoder, wire(value))).toEqual({ kind: "decoded", value });
};

const repeated = (ids: readonly string[]): readonly string[] =>
  ids.filter((id, index) => ids.indexOf(id) !== index);

const askOfState = (state: WorkState): string | null =>
  state.kind === "waitingOnYou" ? state.ask : null;

export const dataContract = (name: string, make: () => Data): void => {
  describe(`${name}: the data the app holds`, () => {
    const data = make();
    const tendies = new Set<string>(data.tendies.map((tendy) => tendy.id));
    const roles = new Set<string>(data.roles.map((role) => role.id));
    const tendyOf = (id: TendyId): Tendy | undefined =>
      data.tendies.find((tendy) => tendy.id === id);

    test("exactly one Tendy has no parent, and it wears the Gardener; a Gardener may also head a garden inside it", () => {
      const roots = data.tendies.filter((tendy) => tendy.parent === null);
      expect(roots.map((tendy) => tendy.role)).toEqual([GARDENER]);
    });

    test("holds what the page draws and nothing more: a value a toolkit publishes reaches the page only as a reading of the Tendy whose board shows it", () => {
      expect(Object.keys(data).sort()).toEqual([
        "answered",
        "appearances",
        "asks",
        "backyards",
        "descriptions",
        "drawn",
        "homesAway",
        "listenerSwitches",
        "machineRoles",
        "machines",
        "moves",
        "pages",
        "repositories",
        "roles",
        "snoozes",
        "tendies",
        "threads",
        "views",
        "waiting",
      ]);
    });

    test("no role, Tendy, ask, page, draw on a region or thread is held twice", () => {
      expect(repeated(data.roles.map((role) => role.id))).toEqual([]);
      expect(repeated(data.tendies.map((tendy) => tendy.id))).toEqual([]);
      expect(repeated(data.asks.map((each) => each.id))).toEqual([]);
      expect(repeated(data.answered.map((each) => each.ask.id))).toEqual([]);
      expect(
        repeated(data.pages.map((page) => `${page.tendy} ${page.page}`)),
      ).toEqual([]);
      expect(repeated(data.threads.map((each) => each.id))).toEqual([]);
      expect(
        repeated(data.drawn.map((drawn) => `${drawn.by} ${drawn.region}`)),
      ).toEqual([]);
      expect(repeated(data.waiting.map((one) => one.id))).toEqual([]);
      expect(repeated(data.descriptions.map((one) => one.tendy))).toEqual([]);
      expect(repeated(data.appearances.map((one) => one.machine))).toEqual([]);
    });

    test("every record is what the wire carries", () => {
      data.roles.forEach((role) => expectDecodes(roleInfo, role));
      data.tendies.forEach((tendy) => expectDecodes(workState, tendy.state));
      data.tendies.forEach((tendy) => expectDecodes(gardenBoard, tendy.board));
      data.asks.forEach((each) => expectDecodes(ask, each));
      data.drawn.forEach((drawn) => expectDecodes(view, drawn.view));
      data.pages.forEach((page) => expectDecodes(pageFormat, page.format));
      data.threads.forEach((each) => expectDecodes(thread, each));
      data.waiting.forEach((one) => expectDecodes(waitingCall, one));
      data.snoozes.forEach((one) => expectDecodes(gardenSnooze, one));
      data.backyards.forEach((one) => expectDecodes(gardenBackyard, one));
      data.machines.forEach((one) => expectDecodes(machineEntry, one));
    });

    test("a call that waits names its id, procedure, what it is about, machine, since when, hand, who wrote it and why it was refused, and never what it carries", () => {
      data.waiting.forEach((one) =>
        expect(Object.keys(one).sort()).toEqual([
          "about",
          "at",
          "from",
          "hand",
          "id",
          "machine",
          "procedure",
          "refused",
        ]),
      );
    });

    test("the machines name the one the daemon runs on first and once, each machine once, and every machine a Tendy runs on", () => {
      expect(data.machines.map((one) => one.kind === "here")).toEqual(
        data.machines.map((_, index) => index === 0),
      );
      expect(repeated(data.machines.map((one) => one.machine))).toEqual([]);
      data.tendies.forEach((tendy) =>
        expect(data.machines.map((one) => one.machine)).toContain(
          tendy.machine,
        ),
      );
    });

    test("every Tendy wears a role held and has a parent held", () => {
      data.tendies.forEach((tendy) => {
        expect(roles.has(tendy.role)).toBe(true);
        expect(tendy.parent === null || tendies.has(tendy.parent)).toBe(true);
      });
    });

    test("a Tendy waiting on the person waits on an ask it raised", () => {
      data.tendies.forEach((tendy) => {
        const id = askOfState(tendy.state);
        if (id !== null)
          expect(data.asks.find((each) => each.id === id)?.from).toBe(tendy.id);
      });
    });

    test("every ask, drawing, page, thread, snooze and Backyard names a Tendy held", () => {
      data.asks.forEach((each) => expect(tendies.has(each.from)).toBe(true));
      data.drawn.forEach((drawn) => expect(tendies.has(drawn.by)).toBe(true));
      data.pages.forEach((page) => expect(tendies.has(page.tendy)).toBe(true));
      data.snoozes.forEach((one) => expect(tendies.has(one.garden)).toBe(true));
      data.backyards.forEach((one) =>
        expect(tendies.has(one.garden)).toBe(true),
      );
      data.threads.forEach((each) =>
        expect(
          each.about.kind !== "page" ||
            data.pages.some(
              (page) =>
                page.tendy === each.tendy &&
                page.page ===
                  (each.about.kind === "page" ? each.about.page : null),
            ),
        ).toBe(true),
      );
    });

    test("a thread on an html page is on the page as a whole: its frame runs no script, so nothing in it is named", () => {
      data.threads.forEach((each) => {
        const about = each.about;
        const shown =
          about.kind === "page"
            ? data.pages.find(
                (page) => page.tendy === each.tendy && page.page === about.page,
              )
            : undefined;
        expect([
          each.id,
          shown?.format === "html" &&
            about.kind === "page" &&
            about.on.kind !== "page",
        ]).toEqual([each.id, false]);
      });
    });

    test("a Tendy draws only into a region of its own board that is left to it: its canvas or a drawing", () => {
      data.drawn.forEach((drawn) => {
        const region = tendyOf(drawn.by)
          ?.board.template.regions.filter(bindsSource)
          .find((each) => each.id === drawn.region);
        expect([
          drawn.by,
          drawn.region,
          LEFT_TO_ITS_TENDY.has(
            CORE_SOURCES[region?.source.name ?? ""]?.shape ?? "list",
          ),
        ]).toEqual([drawn.by, drawn.region, true]);
      });
    });

    test("a page in the data names its Tendy, its id, its format and a whole-number revision, and carries none of its words", () => {
      data.pages.forEach((page) => {
        expect(Object.keys(page).sort()).toEqual([
          "format",
          "page",
          "revision",
          "tendy",
        ]);
        expect([page.page, decodeWith(whole, page.revision).kind]).toEqual([
          page.page,
          "decoded",
        ]);
      });
    });

    test("a page drawn is a page the data holds", () => {
      data.drawn.forEach(({ view }) => {
        if (view.kind === "page")
          expect([
            view.tendy,
            view.page,
            data.pages.some(
              (page) => page.tendy === view.tendy && page.page === view.page,
            ),
          ]).toEqual([view.tendy, view.page, true]);
      });
    });

    test("a reading a Tendy lists is of a source Tend does not own that a region on its board or in a component it shows binds", () => {
      data.tendies.forEach((tendy) => {
        const bound = new Set(
          [
            ...tendy.board.template.regions,
            ...tendy.components.flatMap((one) => one.regions),
          ]
            .filter(bindsSource)
            .map((region) => region.source.name),
        );
        (tendy.readings ?? []).forEach((one) =>
          expect([
            one.source.name,
            bound.has(one.source.name),
            CORE_SOURCES[one.source.name],
          ]).toEqual([one.source.name, true, undefined]),
        );
      });
    });

    test("every proposal on a board is by the person, a role held or a Tendy held, and a move or a removal names a region the board has", () => {
      data.tendies.forEach(({ board }) =>
        board.proposals.forEach((proposal) => {
          const by = proposal.by;
          if (by.kind === "tendy") expect(tendies.has(by.tendy)).toBe(true);
          if (by.kind === "role") expect(roles.has(by.role)).toBe(true);
          if (proposal.edit.kind !== "add")
            expect(board.template.regions.map((region) => region.id)).toContain(
              regionOf(proposal.edit),
            );
        }),
      );
    });
  });
};
