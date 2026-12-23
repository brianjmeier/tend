import { useId } from "react";

import { LongText } from "../../../../../../packages/kit/src/parts/longtext/longtext";
import { LongText as Lines } from "../../../kit/long-text";
import { drawn } from "../drawing";
import { useField } from "../fields";
import { Sentence } from "../../../kit/press-button";

export const DrawnLongText = drawn(LongText, ({ props, set }) => {
  const told = set("does");
  const { held, write } = useField(told, props.value);
  const label = useId();
  return (
    <div
      data-field=""
      className="min-w-0 border-b border-line py-2.5 last:border-b-0 row-inset"
    >
      <div className="flex min-w-0 flex-col items-start gap-2">
        <span
          id={label}
          className="min-w-0 max-w-full break-words text-balance text-ui font-semibold text-ink"
        >
          {told.word}
        </span>
        <Sentence told={told}>
          {(described) => (
            <div
              role="group"
              aria-labelledby={label}
              aria-describedby={described}
              className="w-full min-w-0 max-w-[620px]"
            >
              <Lines
                label={props.name}
                value={held}
                json={props.json}
                onSave={write}
                onCancel={() => {}}
              />
            </div>
          )}
        </Sentence>
      </div>
    </div>
  );
});
