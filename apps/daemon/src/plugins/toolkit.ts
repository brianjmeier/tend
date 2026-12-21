import {
  askingOf,
  decodeWith,
  PLUGIN_GLYPH,
  pluginAsking,
  pluginPressing,
  sheetWords,
  type Answer,
  type Json,
  type PluginSheet,
  type View,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  defineToolkit,
  type Toolkit,
} from "../../../../packages/tend/src/toolkit";
import type { MadeBy } from "../../../../packages/tend/src/ports";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import type { Plugins } from "./index";

const PLUGINS = ToolkitId.spelled("plugins");

export const ONLY_YOUR_PRESS =
  "only the person installs, updates or removes a plugin, with their own press: put it up on your board with plugins.propose, and the person presses it";

export const PROPOSED =
  "The person sees the plugin on your board, with what it places and a press. Nothing is written until they press it.";

export const ONLY_ITS_OWN_PRESS =
  "a plugin is placed only by the press the Plugins toolkit drew with what it places: this press was drawn by something else, so nothing is written";

const PRESSING_UNREAD =
  "pressing is the press a look answered, written out as JSON, as plugins.propose puts it on the board";

const WHAT = {
  type: "string",
  enum: ["install", "update", "remove"],
  description:
    "What is to be done: install a plugin, update one in the person's folder from its source, or remove one from it.",
} as const;

const PLUGIN = {
  type: "string",
  description:
    "For install, a git address, or the whole path of a folder on this machine, starting with /; for update and remove, the plugin's name as saving.where lists it.",
} as const;

const lookAt = (
  plugins: Plugins,
  what: "install" | "update" | "remove",
  plugin: string,
  signal: AbortSignal,
): Promise<Answer> => {
  const asked = decodeWith(pluginAsking, askingOf(what, plugin));
  return asked.kind === "refused"
    ? Promise.resolve(refused("invalid", asked.why))
    : plugins.look(asked.value, signal);
};

const parsed = (text: string): Json | undefined => {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return undefined;
  }
};

const drawnByPlugins = (madeBy: MadeBy): boolean =>
  madeBy.kind === "pressed" &&
  madeBy.pressed.drawnBy.kind === "toolkit" &&
  madeBy.pressed.drawnBy.toolkit === PLUGINS;

const sheetCard = (sheet: PluginSheet): View => {
  const words = sheetWords(sheet);
  return {
    kind: "card",
    items: [
      { kind: "heading", text: words.title, level: 3 },
      {
        kind: "prose",
        markdown: [
          ...words.said,
          words.listed,
          words.files.map((file) => `- ${file}`).join("\n"),
        ].join("\n\n"),
      },
      {
        kind: "press",
        label: words.press,
        tool: "plugins.press",
        input: { pressing: JSON.stringify(sheet.press) },
        open: [],
        glyph: PLUGIN_GLYPH[sheet.kind],
      },
    ],
  };
};

export const pluginsToolkit = (plugins: Plugins): Toolkit =>
  defineToolkit({
    id: PLUGINS,
    name: "Plugins",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      look: {
        says: "Looks at a plugin before anything is written: to install, its name and version, where it came from (a git address is read at its newest commit), every file it would place in the person's folder and the ids its plugin.json says it brings, which the install checks against what the placed code defines and takes out again if they differ; to update, what changed at its source, file by file; to remove, which roles and gardens carry its toolkits, which Tendies run on its roles, and every file it deletes. A plugin that would clash with what the folder holds or write outside it, and an update of a copy the person changed by hand, are refused in words.",
        input: { what: WHAT, plugin: PLUGIN },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) =>
          lookAt(plugins, input.what, input.plugin, tend.signal),
      },
      propose: {
        says: "Puts a plugin up in a region of your board, as plugins.look answers it, with a press only the person can press. Nothing is written until they press it.",
        input: { region: "string", what: WHAT, plugin: PLUGIN },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          const looked = await lookAt(
            plugins,
            input.what,
            input.plugin,
            tend.signal,
          );
          if (looked.kind !== "done") return looked;
          const drawn = await tend.draw(
            input.region,
            sheetCard(looked.done["sheet"] as unknown as PluginSheet),
            "own",
          );
          return drawn.kind === "done" ? done("proposed", PROPOSED) : drawn;
        },
      },
      press: {
        says: "The person's press on a plugin put up with plugins.propose: installs, updates or removes what it showed. An agent proposes; only the person presses.",
        input: {
          pressing: {
            type: "string",
            description: "The press a look answered, written out as JSON.",
          },
        },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          if (tend.caller.kind !== "person")
            return refused("denied", ONLY_YOUR_PRESS);
          if (!drawnByPlugins(tend.madeBy))
            return refused("denied", ONLY_ITS_OWN_PRESS);
          const read = decodeWith(pluginPressing, parsed(input.pressing));
          return read.kind === "refused"
            ? refused("invalid", PRESSING_UNREAD)
            : plugins.press(read.value, tend.signal);
        },
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
