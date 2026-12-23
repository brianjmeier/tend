import type { AskView } from "../../../../packages/view/src/index";
import { Linked } from "../transcript/markdown";

const sentence = (words: string): string =>
  /[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`;

export function AskStanding({ view }: { readonly view: AskView }) {
  if (view.holdsUp === null && view.changed === null && view.overdue === null)
    return null;
  return (
    <div className="flex min-w-0 flex-col gap-1 text-ui">
      {view.holdsUp === null ? null : (
        <p className="m-0 max-w-[72ch] text-ink [overflow-wrap:anywhere]">
          <Linked text={sentence(`Holds up: ${view.holdsUp}`)} />
        </p>
      )}
      {view.overdue === null ? null : (
        <p className="m-0 max-w-[72ch] font-medium text-ink [overflow-wrap:anywhere]">
          <Linked text={sentence(view.overdue)} />
        </p>
      )}
      {view.changed === null ? null : (
        <p className="m-0 max-w-[72ch] text-muted [overflow-wrap:anywhere]">
          <Linked text={sentence(view.changed)} />
        </p>
      )}
    </div>
  );
}
