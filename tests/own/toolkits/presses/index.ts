import {
  defineToolkit,
  done,
  outcomeOf,
  queued,
  refused,
  type At,
  type Tend,
  type View,
} from "tend";

import { HANDOFF, MERGE_CARD } from "./kept";

const BODY =
  "Checks are green on every platform, the review asked for one rename which landed in the second commit, and the migration was tried on a copy of last week's data without a change in row counts.";

const SEEN_AT = "2026-11-24T09:30:00.000Z";

const everyKind = (now: At): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: "Every kind a drawing holds", level: 3 },
    {
      kind: "prose",
      markdown:
        "Prose is **markdown**: `code`, a [link](https://example.com), and <b>html stays words</b>.",
    },
    {
      kind: "row",
      items: [
        {
          kind: "chip",
          state: { kind: "working", verb: "reading", silentFor: null },
        },
        { kind: "word", words: "on time", tone: "calm" },
        { kind: "word", words: "one review left", tone: "amber" },
        { kind: "word", words: "a check failed", tone: "red" },
      ],
    },
    {
      kind: "list",
      items: [
        {
          kind: "note",
          by: "fern",
          at: SEEN_AT,
          text: "Tried the migration on last week's copy.",
        },
        { kind: "progress", value: 3, max: 5 },
        { kind: "timeLeft", startedAt: now, ms: 600_000 },
      ],
    },
    {
      kind: "card",
      items: [
        { kind: "heading", text: "A card inside a card", level: 4 },
        {
          kind: "opens",
          label: "Open Settings",
          subject: { kind: "settings" },
        },
      ],
    },
  ],
});

export const drawnAt = (now: At): View => ({
  kind: "stack",
  items: [
    { kind: "heading", text: "Pull request #42 is ready", level: 2 },
    { kind: "prose", markdown: "Checks are green and the review is done." },
    {
      kind: "press",
      label: "Approve",
      tool: "presses.merge",
      input: { pr: 42 },
      open: ["method", "note"],
      glyph: "play",
    },
    {
      kind: "press",
      label: "Post the summary",
      tool: "presses.comment",
      input: { pr: 42, body: BODY },
      open: [],
      glyph: null,
    },
    {
      kind: "press",
      label: "Release 0.1.3",
      tool: "presses.release",
      input: { version: "0.1.3" },
      open: [],
      glyph: "play",
    },
    {
      kind: "grid",
      columns: [
        { label: "Pull request", beside: [] },
        { label: "Checks", beside: [] },
      ],
      rows: [
        {
          header: "#41",
          beside: [],
          cells: [{ kind: "word", words: "green", tone: "calm" }],
          press: {
            label: "Merge #41",
            tool: "presses.merge",
            input: { pr: 41, method: "squash" },
            open: [],
            glyph: "play",
          },
          menu: [
            {
              label: "Close #41",
              tool: "presses.close",
              input: { pr: 41 },
              open: [],
              glyph: "trash",
            },
          ],
        },
      ],
    },
    everyKind(now),
  ],
});

const CANVAS = "canvas";

const drawnAlready = async (tend: Tend): Promise<true | null> =>
  (await tend.store.get("drawn")) === true ? null : true;

const drawOnce = async (tend: Tend) => {
  const drawn = await tend.draw(
    CANVAS,
    drawnAt(new Date(tend.world.clock.now()).toISOString()),
    "own",
  );
  if (drawn.kind === "done") await tend.store.put("drawn", true);
  return outcomeOf(drawn);
};

export default defineToolkit({
  id: "presses",
  name: "Presses",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    merge: {
      says: "Merges a pull request, made up for the demo.",
      input: {
        pr: "number",
        method: {
          type: "string",
          enum: ["squash", "rebase"],
          description: "How to merge it.",
        },
        note: {
          type: "string",
          optional: true,
          description: "A note kept with the merge.",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) => done("merged", input.pr),
    },
    comment: {
      says: "Posts a comment on a pull request, made up for the demo.",
      input: { pr: "number", body: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) => done("commented", input.pr),
    },
    release: {
      says: "Waits for the release window, made up for the demo.",
      input: { version: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async () => queued("the release window on Thursday", "gate"),
    },
    close: {
      says: "Refuses every close: closing is held in this garden.",
      input: { pr: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: async () =>
        refused(
          "denied",
          "closing is held in this garden until the release is out",
        ),
    },
    card: {
      says: "Draws the card that merges pull request #42 into a region of your board, as this toolkit keeps it.",
      input: { region: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.draw(input.region, MERGE_CARD, "own"),
    },
    handoff: {
      says: "Puts up the hand-over page of pull request #42 in a region of your board, as this toolkit keeps it.",
      input: { region: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.page(input.region, "handoff", {
          kind: "markdown",
          markdown: HANDOFF,
        }),
    },
  },
  listens: [{ id: "draw", every: 1_000, when: drawnAlready, then: drawOnce }],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
