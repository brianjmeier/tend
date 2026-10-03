import { defineStation, local } from "tend"
import { tmux } from "tend/terminals"

export default defineStation({
  id: "verify-receiver",
  title: "Verification receiver",
  machine: local({ terminal: tmux() }),
})
