import { Ask } from "../../../../../../packages/kit/src/parts/ask/ask";
import { chipLook } from "../badge/chip";
import { drawn } from "../drawing";
import { Linked } from "../../../transcript/markdown";

export const DrawnAsk = drawn(Ask, ({ props }) => (
  <section
    data-unasked=""
    className="flex min-w-0 flex-col gap-2 rounded-card border border-line px-3 py-2"
  >
    <span className={chipLook("plain")}>Not asked yet</span>
    <p className="m-0 text-ui font-semibold text-ink [overflow-wrap:anywhere]">
      <Linked text={props.question} />
    </p>
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {props.options.map(([label, consequence]) => (
        <li key={label} className="text-ui text-muted [overflow-wrap:anywhere]">
          <span className="font-semibold text-ink">{label}</span>
          {consequence === "" ? null : <Linked text={` · ${consequence}`} />}
        </li>
      ))}
    </ul>
  </section>
));
