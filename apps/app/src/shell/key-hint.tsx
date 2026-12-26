import { Kbd } from "../kit/primitives";
import { useTouched } from "../screen/on-screen";
import { facedKey } from "./key-face";
import { printedFor, type Mods, type ShellCommand } from "./keys";

type Hint =
  | { readonly command: ShellCommand["kind"]; readonly mods: Mods }
  | { readonly keys: string };

export function KeyHint(hint: Hint) {
  if (useTouched()) return null;
  return (
    <span aria-hidden="true">
      <Kbd>
        {"keys" in hint
          ? hint.keys
          : facedKey(printedFor(hint.command, hint.mods))}
      </Kbd>
    </span>
  );
}
