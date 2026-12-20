import { useRef, useState } from "react";
import { SayId } from "../../../../packages/protocol/src/index";
import { toolkitHelp } from "../../../../packages/protocol/src/toolkit-help";
import { hereMachineOf } from "../../../../packages/view/src/machines";
import { homeKnownOf } from "../../../../packages/view/src/set-up";
import { useLive } from "../descriptions/live";
import { usePresses } from "../descriptions/presses";
import { useSeats } from "../descriptions/seats";
import { Confirm } from "../kit/confirm";
import { Press } from "../kit/primitives";
import { Note } from "./note";

type Topic = Parameters<typeof toolkitHelp>[0];
type Request = {
  readonly id: SayId;
  readonly words: string;
  readonly home: string | null;
};

export function AskHome({
  topic,
  machine,
  handed,
}: {
  readonly topic: Topic;
  readonly machine: string;
  readonly handed: boolean;
}) {
  const { data } = useLive();
  const presses = usePresses();
  const { beside } = useSeats();
  const known = homeKnownOf(data);
  const home = known.kind === "home" ? known.home : null;
  const linked =
    handed || machine !== hereMachineOf(data) || home?.machine !== machine;
  const words = toolkitHelp(
    linked ? { ...topic, source: "", reason: "" } : topic,
  );
  const [request, show] = useState<Request | null>(null);
  const [failure, refuse] = useState<string | null>(null);
  const [waiting, wait] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const begin = () => {
    refuse(null);
    show({
      words,
      id: SayId.spelled(presses.ids.mint()),
      home: home?.id ?? null,
    });
  };
  if (waiting) return <Note notice={{ words: waiting, tone: "info" }} />;
  const ask = (
    <Press kind="quiet" icon="home" onClick={begin}>
      Ask Home
    </Press>
  );
  if (request === null) return ask;
  const blocked =
    home === null
      ? "Reconnect to Home to send this request."
      : request.words !== words || request.home !== home.id
        ? "Home or your folder changed. Close this request and ask again."
        : null;
  const send = async () => {
    if (busy.current || blocked || !home) return;
    busy.current = true;
    setSending(true);
    const result = await presses.ask({
      kind: "sayTo",
      tendy: home.id,
      id: request.id,
      words: request.words,
      goes: "after",
    });
    busy.current = false;
    setSending(false);
    if (result.kind === "refused") return refuse(result.why);
    show(null);
    if (result.kind === "waits") return wait(`Waiting for ${result.waitsFor}.`);
    beside.open(home.id);
  };
  const problem = blocked ?? failure;
  return (
    <>
      {ask}
      <Confirm
        title="Ask Home for help?"
        icon="send"
        verb={sending ? "Sending…" : "Send to Home"}
        press="primary"
        onConfirm={sending || blocked ? null : () => void send()}
        onCancel={() => {
          if (!busy.current) show(null);
        }}
      >
        <div className="max-h-[45dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <p className="m-0 whitespace-pre-wrap">{request.words}</p>
          {linked && (
            <p className="mb-0 text-meta">
              Work on the original folder. The machine’s paths, source and error
              details stay here.
            </p>
          )}
          {problem && <Note notice={{ words: problem, tone: "error" }} />}
        </div>
      </Confirm>
    </>
  );
}
