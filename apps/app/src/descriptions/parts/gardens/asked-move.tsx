import type { TendyId } from "../../../../../../packages/protocol/src/index";
import type { MoveAsked } from "../../../../../../packages/view/src/index";
import { GlyphPress } from "../../../kit/glyph-press";
import { WordsDialog, type WordsAsked } from "../../../kit/words-dialog";
import type { Send } from "../../acts";

const refusingWhy = (asked: MoveAsked): WordsAsked => ({
  title: `Refuse moving ${asked.name} from ${asked.from} into ${asked.into}?`,
  label: "Why",
  verb: "Refuse",
  icon: "x",
  press: "danger",
});

export function AskedMove({
  head,
  indent,
  asked,
  act,
  onRefuse,
}: {
  readonly head: TendyId;
  readonly indent: number;
  readonly asked: MoveAsked;
  readonly act: Send;
  readonly onRefuse: () => void;
}) {
  const moving = `${asked.name} from ${asked.from} into ${asked.into}`;
  return (
    <div
      role="group"
      aria-label={asked.question}
      style={{ paddingLeft: `${indent}px` }}
      className="flex w-full min-w-0 items-start gap-1 pb-2 pr-1 text-meta"
    >
      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
        <span className="text-ink">{asked.question}</span>
        <span className="text-muted">{asked.why}</span>
        {asked.changes.map((change) => (
          <span key={change} className="text-warning-text">
            {change}
          </span>
        ))}
      </span>
      <GlyphPress
        mark={null}
        glyph="check"
        words={`Agree to move ${moving}`}
        keys={null}
        look="row"
        current={false}
        disabled={false}
        onPress={() =>
          void act({
            kind: "answerMove",
            tendy: asked.tendy,
            head,
            answer: "agree",
            words: "",
          })
        }
      />
      <GlyphPress
        mark={null}
        glyph="x"
        words={`Refuse moving ${moving}…`}
        keys={null}
        look="row"
        current={false}
        disabled={false}
        onPress={onRefuse}
      />
    </div>
  );
}

export function RefusingMove({
  head,
  asked,
  act,
  onClose,
}: {
  readonly head: TendyId;
  readonly asked: MoveAsked;
  readonly act: Send;
  readonly onClose: () => void;
}) {
  return (
    <WordsDialog
      asked={refusingWhy(asked)}
      onSend={(words) => {
        onClose();
        void act({
          kind: "answerMove",
          tendy: asked.tendy,
          head,
          answer: "refuse",
          words,
        });
      }}
      onCancel={onClose}
    />
  );
}
