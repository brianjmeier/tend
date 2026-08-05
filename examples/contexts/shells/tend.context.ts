import { defineContext, local, type Launch } from "tend"
import { zellij } from "tend/terminals"

export const plainLoginShell: Launch = {
  executable: "/usr/bin/env",
  args: ["bash", "-l"],
}

export default defineContext({
  id: "shells",
  title: "Shells",
  machine: local({ terminal: zellij() }),
  commands: {
    "open-shell": {
      description: "Open a plain shell session.",
      input: {},
      run: (tend) =>
        tend.sessions.spawn({
          displayName: "Shell",
          launch: plainLoginShell,
        }),
    },
  },
})
