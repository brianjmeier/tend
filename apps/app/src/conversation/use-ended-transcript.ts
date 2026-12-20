import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  isRefused,
  isWaits,
  type Client,
} from "../../../../packages/client/src/index";
import type { Cursor, TendyId } from "../../../../packages/protocol/src/index";
import { history, HISTORY_BYTES, type Merged } from "./history";
import { NO_HISTORY, type HistoryView } from "./live";
import type { Transcript } from "./transcript";

type Read = { readonly transcript: Transcript; readonly history: HistoryView };

const READING: Read = { transcript: { kind: "reading" }, history: NO_HISTORY };

const waitsWords = (machine: string): string =>
  `The conversation waits for the link to ${machine}.`;

export const useEndedTranscript = (client: Client, tendy: TendyId) => {
  const held = useMemo(() => history(HISTORY_BYTES), [client, tendy]);
  const [read, setRead] = useState<Read>(READING);
  const loading = useRef(false);
  const note = useRef<string | null>(null);
  const shown = useCallback(
    (loadingNow: boolean): Read => {
      const navigation = held.navigation();
      return {
        transcript: { kind: "read", rows: held.rows() },
        history: {
          earlier: navigation.earlier !== null,
          gaps: navigation.gaps,
          loading: loadingNow,
          note: note.current,
        },
      };
    },
    [held],
  );
  const kept = (merged: Merged): void => {
    if (merged.kind === "full") note.current = merged.why;
  };
  useEffect(() => {
    let mounted = true;
    setRead(READING);
    void client
      .call("tendies.transcript", { tendy, at: null })
      .then((called) => {
        if (!mounted) return;
        if (isRefused(called))
          return setRead({
            transcript: { kind: "refused", why: called.why },
            history: NO_HISTORY,
          });
        if (isWaits(called))
          return setRead({
            transcript: { kind: "refused", why: waitsWords(called.machine) },
            history: NO_HISTORY,
          });
        held.merge(called.rows, "newest");
        setRead(shown(false));
      });
    return () => {
      mounted = false;
    };
  }, [client, tendy, held, shown]);
  const ask = async (cursor: Cursor): Promise<void> => {
    if (loading.current) return;
    loading.current = true;
    note.current = null;
    setRead(shown(true));
    const called = await client.call("tendies.transcript", {
      tendy,
      at: cursor,
    });
    loading.current = false;
    if (isRefused(called))
      note.current = `Earlier messages could not be read: ${called.why}`;
    else if (isWaits(called))
      note.current = `Earlier messages wait for the link to ${called.machine}.`;
    else kept(held.merge(called.rows, "asked"));
    setRead(shown(false));
  };
  return {
    ...read,
    earlier: async () => {
      const cursor = held.navigation().earlier;
      if (cursor !== null) await ask(cursor);
    },
    gap: (after: number) => ask({ kind: "after", row: after }),
    pin: (seen: readonly number[]) => held.pin(seen),
  };
};
