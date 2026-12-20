import type {
  PageRead,
  PhonePage,
} from "../../../../packages/protocol/src/index";

export const phonePageOf = ({ revision, body }: PageRead): PhonePage =>
  body.kind === "scripted"
    ? { kind: "notCrossed", revision }
    : { kind: "crossed", revision, body };
