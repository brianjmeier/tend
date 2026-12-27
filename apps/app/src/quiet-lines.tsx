import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { Data } from "../../../packages/view/src/index";

type Heard = (line: number) => void;

/** The lines of the data stream that changed nothing in the data, counted. */
export type QuietLines = {
  readonly watch: (heard: Heard) => () => void;
};

export const quietLines = (): QuietLines & { readonly tell: () => void } => {
  const watchers = new Set<Heard>();
  let line = 0;
  return {
    watch: (heard) => {
      watchers.add(heard);
      return () => void watchers.delete(heard);
    },
    tell: () => {
      line += 1;
      for (const heard of [...watchers]) heard(line);
    },
  };
};

const NO_STREAM: QuietLines = { watch: () => () => {} };

const Given = createContext<QuietLines>(NO_STREAM);

/** Tells once a commit, however many lines came, and not when the data moved in it: an effect on the data runs then. */
function Telling({
  lines,
  data,
  tell,
}: {
  readonly lines: QuietLines;
  readonly data: Data | null;
  readonly tell: () => void;
}) {
  const [line, setLine] = useState(0);
  const told = useRef({ line, data });
  useEffect(() => lines.watch(setLine), [lines]);
  useEffect(() => {
    const was = told.current;
    told.current = { line, data };
    if (was.line !== line && was.data === data) tell();
  }, [tell, line, data]);
  return null;
}

export function QuietLinesGiven({
  lines,
  data,
  children,
}: {
  readonly lines: QuietLines;
  readonly data: Data | null;
  readonly children: ReactNode;
}) {
  const [given] = useState(quietLines);
  return (
    <Given.Provider value={given}>
      <Telling lines={lines} data={data} tell={given.tell} />
      {children}
    </Given.Provider>
  );
}

export const useQuietLine = (heard: Heard): void => {
  const lines = useContext(Given);
  const latest = useRef(heard);
  latest.current = heard;
  useEffect(() => lines.watch((line) => latest.current(line)), [lines]);
};
