import { scriptedFraming, windowNonce } from "../../../../apps/app/src/regions/framing"
import { startNotes, storageKeeps } from "../../../../apps/app/src/descriptions/starts"

Object.defineProperty(globalThis, "tendKept", { value: Object.freeze({ startNotes, storageKeeps, scriptedFraming, windowNonce }) })
