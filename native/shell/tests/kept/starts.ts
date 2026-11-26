import { scriptedFraming, windowNonce } from "../../../../apps/app/src/regions/framing"
import { pageStart, storageNotes } from "../../../../apps/app/src/regions/starts"

Object.defineProperty(globalThis, "tendKept", { value: Object.freeze({ pageStart, storageNotes, scriptedFraming, windowNonce }) })
