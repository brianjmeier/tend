import stationShape from "../../../packages/tend/src/station-config.ts?raw"
import { FileEditor, memoryDraftStore, type FileEditorTransport } from "../../../packages/kit/src/index"

const transport: FileEditorTransport = {
  load: async () => ({ revision: "st-11", text: stationShape }),
  save: async () => ({ kind: "saved", revision: "st-11" }),
}

export function StationCodeFixture() {
  return (
    <main className="flex h-screen flex-col bg-paper text-ink">
      <FileEditor
        owner="st-11"
        resource={{ machine: "local", root: "tend", path: "packages/tend/src/station-config.ts" }}
        transport={transport}
        store={memoryDraftStore()}
        className="min-h-0 flex-1"
      />
    </main>
  )
}
