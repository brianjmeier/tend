import { defineAction } from "@openuidev/lang-core"
import { z } from "zod/v4"

import { words } from "./part"

export const Do = defineAction({
  name: "Do",
  description: "What pressing does, by the name the page that shows it knows it by.",
  params: z.object({ what: words }),
})
