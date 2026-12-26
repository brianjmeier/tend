import {
  scriptedFraming,
  windowNonce,
} from "../../../../apps/app/src/descriptions/region-kinds/framing";
import {
  durableStartNotes,
  notesAtStartup,
  openedNotes,
} from "../../../../apps/app/src/descriptions/starts-kept";
import { markOf } from "../../../../apps/app/src/descriptions/starts";

Object.defineProperty(globalThis, "tendKept", {
  value: Object.freeze({
    durableStartNotes,
    markOf,
    notesAtStartup,
    openedNotes,
    scriptedFraming,
    windowNonce,
  }),
});
