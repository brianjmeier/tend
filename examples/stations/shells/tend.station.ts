import { defineStation, local, type Launch } from "tend"
import { zellij } from "tend/terminals"

export const plainLoginShell: Launch = {
  executable: "/usr/bin/env",
  args: ["bash", "-l"],
}

export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "shells",
  title: "Shells",
  machine: local({ terminal: zellij() }),
  actions: {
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
