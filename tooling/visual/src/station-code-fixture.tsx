import stationShape from "../../../packages/tend/src/context-config.ts?raw"
import { FileEditor, memoryDraftStore, type FileEditorTransport } from "../../../packages/kit/src/index"

/** ST-11 / ST-01's 4:00 frame — "the code, one screen": the station's whole
 *  shape (`packages/tend/src/context-config.ts`, read at build time, so the
 *  frame is always the file as it stands) in Tend's own file editor, from
 *  its first line to its last. Read-only: a save answers the same copy. */
const transport: FileEditorTransport = {
  load: async () => ({ revision: "st-11", text: stationShape }),
  save: async () => ({ kind: "saved", revision: "st-11" }),
}

export function StationCodeFixture() {
  return (
    <main className="flex h-screen flex-col bg-paper text-ink">
      <FileEditor
        owner="st-11"
        resource={{ machine: "local", root: "tend", path: "packages/tend/src/context-config.ts" }}
        transport={transport}
        store={memoryDraftStore()}
        className="min-h-0 flex-1"
      />
    </main>
  )
}
