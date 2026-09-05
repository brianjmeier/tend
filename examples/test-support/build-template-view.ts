import { buildContextViewModule } from "../../apps/daemon/src/contexts/context-view"

const viewPath = Bun.argv[2]
if (viewPath === undefined) throw new Error("A template view path is required.")
process.stdout.write(await buildContextViewModule(viewPath))
