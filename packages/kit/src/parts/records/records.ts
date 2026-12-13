import { z } from "zod/v4"

import { holdsOnly, lines, part, words } from "../../part"
import { Item } from "../item/item"
import { Press } from "../press/press"
import { SIGNED } from "./records.signature"

export const Records = part({
  name: "Records",
  description: "A named list of records, a row per Item, with the Presses it holds (such as Add) beside its name.",
  props: z.object({ name: words, children: holdsOnly(Item, Press) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [Records("MCP servers", [add, notes, mail])])',
      'add = Press("Add a server", "plus", @Do("Add an MCP server the Tendies here may call."))',
      'notes = Item("notes", "Set here", [Press("Edit", "pencil", @Do("Change the notes server.")), Press("Remove", "x", @Do("Remove the notes server."))], "here")',
      'mail = Item("mail", "from Home", [], "above")',
    ),
    narrow: true,
  },
})
