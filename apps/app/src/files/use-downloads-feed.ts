import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Call, Called } from "../../../../packages/client/src/index";
import {
  sameJson,
  type Download,
} from "../../../../packages/protocol/src/index";
import { thrownWords, type Timers } from "../../../../packages/world/src/index";
import type { Notice } from "../kit/refusal";
import { outcomeOf } from "../outcome";
import { useQuietLine } from "../quiet-lines";
import type { DownloadsView, Reveal } from "./downloads";

export const DOWNLOADS_BUSY_POLL_MS = 500;

export type DownloadsFeed = {
  readonly call: Call;
  readonly timers: Timers;
  readonly changed: unknown;
  readonly reveal: Reveal;
  readonly told: (notice: Notice) => void;
  readonly reads: boolean;
};

const NONE: readonly Download[] = [];

const moving = (records: readonly Download[]): boolean =>
  records.some((record) => record.kind === "downloading");

export const useDownloadsFeed = ({
  call,
  timers,
  changed,
  reveal,
  told,
  reads,
}: DownloadsFeed): DownloadsView => {
  const [records, setRecords] = useState<readonly Download[]>(NONE);
  const read = useRef<() => void>(() => {});
  const telling = useRef(told);
  telling.current = told;
  useEffect(() => {
    let live = true;
    let reading = false;
    let queued = false;
    let timer: unknown = null;
    const next = (): void => {
      if (reading) {
        queued = true;
        return;
      }
      reading = true;
      timers.clearTimeout(timer);
      timer = null;
      const settled = (listed: readonly Download[] | null): void => {
        reading = false;
        if (!live) return;
        if (listed !== null)
          setRecords((was) => (sameJson(was, listed) ? was : listed));
        if (queued) {
          queued = false;
          next();
          return;
        }
        if (listed !== null && moving(listed))
          timer = timers.setTimeout(next, DOWNLOADS_BUSY_POLL_MS);
      };
      call("downloads.list", {}).then(
        (called) => {
          const outcome = outcomeOf(called);
          settled(outcome.kind === "answer" ? outcome.answer : null);
        },
        () => settled(null),
      );
    };
    read.current = next;
    return () => {
      live = false;
      read.current = () => {};
      timers.clearTimeout(timer);
    };
  }, [call, timers]);
  useEffect(() => {
    if (reads) read.current();
  }, [call, timers, changed, reads]);
  useQuietLine(() => {
    if (reads) read.current();
  });
  const settle = useCallback(
    (work: Promise<Called<"downloads.again">>): void => {
      void work.then(
        (called) => {
          const outcome = outcomeOf(called);
          if (outcome.kind === "refused")
            telling.current({ words: outcome.why, tone: "error" });
          read.current();
        },
        (error: unknown) =>
          telling.current({ words: thrownWords(error), tone: "error" }),
      );
    },
    [],
  );
  const open = useCallback(
    (record: Download): void => {
      if (record.kind !== "done") return;
      void reveal(record.path).then((revealed) => {
        if (revealed.kind === "told") telling.current(revealed.notice);
      });
    },
    [reveal],
  );
  const again = useCallback(
    (record: Download): void =>
      settle(call("downloads.again", { id: record.id })),
    [call, settle],
  );
  const retry = useCallback(
    (record: Download): void =>
      settle(call("downloads.retry", { id: record.id })),
    [call, settle],
  );
  return useMemo(
    () => ({ records, open, again, retry }),
    [records, open, again, retry],
  );
};
