import { refused } from "../../../../packages/tend/src/answers"
import { defineToolkit, type Toolkit } from "../../../../packages/tend/src/toolkit"
import type { Plugins } from "./index"

export const ONLY_YOUR_PRESS = "only the person installs, updates or removes a plugin, with their own press: put it up on your board with plugins.propose, and the person presses it"

export const PROPOSED = "The person sees the plugin on your board, with what it places and a press. Nothing is written until they press it."

export const pluginsToolkit = (_plugins: Plugins): Toolkit =>
  defineToolkit({ id: "plugins", name: "Plugins", settings: [], secrets: [], tools: { look: { says: "Not yet.", input: {}, onlyReads: true, call: async () => refused("invalid", "not yet") } }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, components: {}, ended: async () => {} })
