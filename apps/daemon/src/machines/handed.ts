import type {
  PluginLine,
  YourFolder,
} from "../../../../packages/protocol/src/index";
import type { Files } from "../../../../packages/world/src/index";
import type { CodeState } from "../loader/index";
import { yoursOf } from "../loader/yours";
import { HANDED } from "./placer";

export type Handed =
  | { readonly kind: "none" }
  | { readonly kind: "handed"; readonly at: string; readonly from: string };

const NONE: Handed = { kind: "none" };

const HANDED_FOLDER = /^[A-Za-z0-9]{10}$/;

const said = async (
  files: Pick<Files, "read">,
  path: string,
): Promise<string | null> =>
  files.read(path).then(
    (bytes) => new TextDecoder().decode(bytes),
    () => null,
  );

export const handedAt = async (
  files: Pick<Files, "read">,
  place: string | null,
): Promise<Handed> => {
  if (place === null) return NONE;
  const pointer = await said(files, `${place}/${HANDED}`);
  if (pointer === null) return NONE;
  const [folder = "", , ...from] = pointer.replace(/\n$/, "").split("\n");
  return HANDED_FOLDER.test(folder)
    ? { kind: "handed", at: `${place}/${folder}`, from: from.join("\n") }
    : NONE;
};

export const handedFolders = (handed: Handed): readonly string[] =>
  handed.kind === "handed" ? [handed.at] : [];

export const handedYours = (
  handed: Handed,
  code: string,
  state: CodeState,
  plugins: readonly PluginLine[],
): YourFolder => {
  const yours = yoursOf(
    [code, ...handedFolders(handed)],
    state,
    "handed",
    plugins,
  );
  return yours.kind === "unnamed" || handed.kind === "none"
    ? yours
    : { ...yours, folder: handed.from };
};
