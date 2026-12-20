import {
  scriptedFraming,
  windowNonce,
} from "../../../../apps/app/src/descriptions/region-kinds/framing";
import {
  durableStartNotes,
  notesAtStartup,
  openedNotes,
} from "../../../../apps/app/src/descriptions/starts-kept";

Object.defineProperty(globalThis, "tendKept", {
  value: Object.freeze({
    durableStartNotes,
    notesAtStartup,
    openedNotes,
    scriptedFraming,
    windowNonce,
  }),
});
