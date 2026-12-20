import { useState } from "react";

import { Surface, type Pressed } from "../../src/descriptions/description";
import { pressingPorts } from "./seen";

export function Opening({
  shut,
  open,
  onDo,
}: {
  readonly shut: string;
  readonly open: string;
  readonly onDo: (pressed: Pressed) => void;
}) {
  const [text, setText] = useState(shut);
  const [ports] = useState(() =>
    pressingPorts((pressed) => {
      onDo(pressed);
      setText(pressed.what === "open" ? open : shut);
    }),
  );
  return <Surface text={text} ports={ports} />;
}
