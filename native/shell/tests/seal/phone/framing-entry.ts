import {
  fileFraming,
  framesChecked,
  scriptedFraming,
  windowNonce,
} from "../../../../../apps/app/src/descriptions/region-kinds/framing";

Object.defineProperty(globalThis, "tendFraming", {
  value: Object.freeze({
    fileFraming,
    scriptedFraming,
    windowNonce,
    framesChecked,
  }),
});
