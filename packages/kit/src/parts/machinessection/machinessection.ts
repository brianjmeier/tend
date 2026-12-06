import { z } from "zod/v4"

import { part } from "../../part"
import { SIGNED } from "./machinessection.signature"

export const MachinesSection = part({
  name: "MachinesSection",
  description: "The Machines section of Tend's settings: this machine and each linked one, with the daemon, moving Home, linked machines, the folder of your own code and MCP servers. Read live, and drawn only where Tend's settings open; anywhere else it says so.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [MachinesSection()])', narrow: false },
})
