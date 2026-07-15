import { defineContext } from "tend"
import { createPrBabysittersContextDefinition } from "./pr-babysitters"

export default defineContext(
  createPrBabysittersContextDefinition({
    repository: "brianjmeier/michiadas",
  }),
)
