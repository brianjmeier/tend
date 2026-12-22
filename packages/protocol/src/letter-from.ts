import type { MailAbout } from "./comments";
import { union, words } from "./decode";
import type { Hand } from "./answer";
import { PageId, RegionId, RoleId, TendyId, ToolkitId } from "./ids";

export type OwnCode =
  | { readonly kind: "role"; readonly role: RoleId }
  | { readonly kind: "toolkit"; readonly toolkit: ToolkitId }
  | { readonly kind: "written" };

export const ownCode = union<OwnCode>({
  role: { role: RoleId },
  toolkit: { toolkit: ToolkitId },
  written: {},
});

export const mailOrFyi = words<"mail" | "fyi">(["mail", "fyi"]);

export type LetterFrom =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "tend" }
  | { readonly kind: "comments" }
  | { readonly kind: "reply" }
  | { readonly kind: "page"; readonly page: PageId; readonly region: RegionId }
  | { readonly kind: "code"; readonly code: OwnCode };

export const letterFromCodec = union<LetterFrom>({
  person: {},
  tendy: { tendy: TendyId },
  tend: {},
  comments: {},
  reply: {},
  page: { page: PageId, region: RegionId },
  code: { code: ownCode },
});

export type Naming = {
  readonly person: string;
  readonly tendy: (tendy: TendyId) => string;
};

export const aboutKept = (from: Hand, about: MailAbout): MailAbout =>
  from.kind === "tend" ||
  about.kind === "fyi" ||
  ((about.kind === "code" || about.kind === "askClosed") &&
    from.kind === "tendy")
    ? about
    : { kind: "nothing" };

export const isFyi = (about: MailAbout): boolean =>
  about.kind === "fyi" || (about.kind === "code" && about.told === "fyi");

export const letterFrom = (from: Hand, about: MailAbout): LetterFrom => {
  const kept = aboutKept(from, about);
  if (
    kept.kind === "nothing" ||
    kept.kind === "fyi" ||
    kept.kind === "answer" ||
    kept.kind === "askCleared" ||
    kept.kind === "askClosed" ||
    kept.kind === "shared"
  )
    return from;
  if (kept.kind === "page")
    return { kind: "page", page: kept.page, region: kept.region };
  if (kept.kind === "code") return { kind: "code", code: kept.code };
  return { kind: kept.kind };
};

export const letterFromWords = (from: LetterFrom, naming: Naming): string => {
  switch (from.kind) {
    case "person":
      return naming.person;
    case "tendy":
      return naming.tendy(from.tendy);
    case "tend":
      return "Tend";
    case "comments":
      return "Tend, with comments on a page";
    case "reply":
      return "Tend, with a reply on a comment";
    case "page":
      return `the script of the page "${from.page}" in ${from.region}`;
    case "code":
      return codeWords(from.code);
  }
};

const codeWords = (code: OwnCode): string => {
  if (code.kind === "role") return `Tend, by the code of the role ${code.role}`;
  if (code.kind === "toolkit")
    return `Tend, by the code of the toolkit ${code.toolkit}`;
  return "Tend, by a listener written with tendy.listen";
};
