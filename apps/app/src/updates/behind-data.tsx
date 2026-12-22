import { useEffect, useRef, useState } from "react";

import { versionOfBuild } from "../../../../packages/protocol/src/index";
import { Icon } from "../kit/icons";
import { pressClass } from "../kit/primitives";
import {
  behindShown,
  progressOf,
  type UpdateSnapshot,
  type UpdatesPort,
} from "./updates";
import { useUpdateSnapshot } from "./use-update-snapshot";

const nextStep = (
  port: UpdatesPort,
  snapshot: UpdateSnapshot,
): (() => Promise<UpdateSnapshot>) | null => {
  if (snapshot.message !== null) return null;
  const { token } = snapshot;
  if (token === null) return null;
  if (snapshot.phase === "available")
    return () => port.prepare(token, "download");
  if (snapshot.phase === "downloaded")
    return () => port.prepare(token, "stage");
  return snapshot.phase === "staged" ? () => port.install(token) : null;
};

export function BehindData({
  port,
  window: ours,
  data,
}: {
  readonly port: UpdatesPort;
  readonly window: string;
  readonly data: string;
}) {
  const { snapshot, failure, accept, fail } = useUpdateSnapshot(port);
  const [updating, setUpdating] = useState(false);
  const looked = useRef(false);
  const taken = useRef(-1);
  // The check made as the window opened may have run before it knew the data was newer.
  useEffect(() => {
    if (looked.current || snapshot === null || snapshot.phase === "checking")
      return;
    looked.current = true;
    if (snapshot.phase === "idle" || snapshot.phase === "failed")
      void port.retry().then(accept, fail);
  });
  const step = snapshot === null ? null : nextStep(port, snapshot);
  useEffect(() => {
    if (!updating || snapshot === null || step === null) return;
    if (taken.current >= snapshot.revision) return;
    taken.current = snapshot.revision;
    void step().then(accept, fail);
  });
  const stuck =
    failure ??
    (snapshot === null || step !== null || snapshot.phase === "idle"
      ? null
      : snapshot.message);
  const shown = behindShown(
    versionOfBuild(ours),
    versionOfBuild(data),
    snapshot,
  );
  const progress = snapshot === null ? null : progressOf(snapshot);
  const busy = updating && stuck === null;
  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-3 bg-paper px-6 text-center text-ink"
      data-app=""
      data-behind-data=""
    >
      <h1 className="m-0 text-pane-title font-semibold">{shown.title}</h1>
      <p className="m-0 max-w-[32rem] text-ui text-muted">{shown.words}</p>
      {stuck === null ? null : (
        <p role="alert" className="m-0 max-w-[32rem] text-ui break-words">
          {stuck}
        </p>
      )}
      {busy ? (
        <p role="status" className="m-0 text-ui text-muted">
          {progress ?? "Updating Tend"}
        </p>
      ) : stuck !== null && snapshot?.phase !== "unavailable" ? (
        <button
          type="button"
          className={pressClass("primary")}
          onClick={() => {
            looked.current = true;
            void port.retry().then(accept, fail);
          }}
        >
          <Icon name="retry" size={14} />
          Retry
        </button>
      ) : step !== null ? (
        <button
          type="button"
          className={pressClass("primary")}
          onClick={() => setUpdating(true)}
        >
          <Icon name="download" size={14} />
          Update Tend
        </button>
      ) : null}
    </div>
  );
}
