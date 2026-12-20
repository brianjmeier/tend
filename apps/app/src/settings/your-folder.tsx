import { useState, type ReactNode } from "react";

import type {
  Call,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import {
  SettingId,
  type Json,
  type YourFolder,
} from "../../../../packages/protocol/src/index";
import {
  yourFolderView,
  yourPluginsView,
  type YourFolderReading,
  type YourFolderView,
} from "../../../../packages/view/src/your-folder";
import { cx } from "../kit/icons";
import { useAskedWhileSeen } from "../kit/asked-while-seen";
import { outcomeOf } from "../outcome";
import { AskHome } from "./ask-home";
import { Note } from "./note";
import { Plugins, type PluginCalls } from "./plugins";
import { MARK, ROW } from "./row";

export const YOUR_FOLDER = SettingId.spelled("code.own");

export const YOUR_FOLDER_EVERY_MS = 1_000;

export type YourFolderPlace =
  | { readonly kind: "none" }
  | {
      readonly kind: "here";
      readonly machine: string;
      readonly read: () => Promise<YourFolder | Refused | Waits>;
      readonly plugins: PluginCalls;
    };

export const yourFolderOn = (call: Call, machine: string): YourFolderPlace => ({
  kind: "here",
  machine,
  read: () => call("code.yours", { machine }),
  plugins: {
    look: (asking) => call("plugins.look", asking),
    press: (pressing) => call("plugins.press", pressing),
  },
});

const NEVER_SETTLED = (): boolean => false;

const NAMED_HERE = (folder: YourFolder): boolean => folder.from === "here";

const useYourFolder = (
  read: () => Promise<YourFolder | Refused | Waits>,
  value: Json,
  settled: (folder: YourFolder) => boolean,
  box: HTMLElement | null,
): YourFolderReading => {
  const [reading, setReading] = useState<YourFolderReading>({
    kind: "reading",
  });
  useAskedWhileSeen(
    box,
    YOUR_FOLDER_EVERY_MS,
    read,
    (called) => {
      const outcome = outcomeOf(called);
      const heard: YourFolderReading =
        outcome.kind === "answer"
          ? { kind: "read", folder: outcome.answer }
          : { kind: "refused", why: outcome.why };
      setReading(heard);
      return heard.kind === "read" && settled(heard.folder)
        ? "settled"
        : "again";
    },
    value,
  );
  return reading;
};

const takesPlugins = (reading: YourFolderReading): boolean =>
  reading.kind === "read" &&
  reading.folder.from === "here" &&
  (reading.folder.kind === "current" || reading.folder.kind === "refused");

function Said({ view }: { readonly view: YourFolderView }) {
  if (view.words === null) return null;
  if (view.tone === "quiet")
    return (
      <p className="m-0 break-words pb-1 text-meta text-muted">{view.words}</p>
    );
  return (
    <Note
      notice={{
        words: view.words,
        tone: view.tone === "refused" ? "error" : "info",
      }}
    />
  );
}

function Lines({
  view,
  machine,
  handed,
}: {
  readonly view: YourFolderView;
  readonly machine: string;
  readonly handed: boolean;
}) {
  if (view.lines.length === 0) return null;
  return (
    <dl className="m-0 pb-1">
      {view.lines.map((line) => (
        <div
          key={line.label}
          data-your-folder-line=""
          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-[2px] text-meta"
        >
          <dt className="w-[220px] max-w-full flex-none text-muted [overflow-wrap:anywhere]">
            {line.label}
          </dt>
          <dd className="m-0 flex min-w-0 flex-[1_1_200px] flex-col gap-1">
            {line.kind === "toolkits" && line.toolkits.length > 0 && !handed ? (
              line.toolkits.map((name) => (
                <div
                  key={name}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span
                    className={cx("min-w-0 [overflow-wrap:anywhere]", MARK)}
                  >
                    {name}
                  </span>
                  <AskHome
                    machine={machine}
                    handed={false}
                    topic={{ kind: "personal", name, reason: "", source: "" }}
                  />
                </div>
              ))
            ) : (
              <div className="flex flex-wrap items-start gap-2">
                <span
                  className={cx(
                    "min-w-0 flex-[1_1_160px] [overflow-wrap:anywhere]",
                    MARK,
                  )}
                >
                  {line.names}
                </span>
                {line.kind === "refused" && (
                  <AskHome
                    machine={machine}
                    handed={handed}
                    topic={{
                      kind: "refused",
                      name: line.label,
                      reason: line.names,
                      source: "",
                    }}
                  />
                )}
              </div>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Details({
  reading,
  machine,
}: {
  readonly reading: YourFolderReading;
  readonly machine: string;
}) {
  const view = yourFolderView(reading);
  const folder = reading.kind === "read" ? reading.folder : null;
  const handed = folder?.from === "handed";
  return (
    <div className="row-inset flex flex-col gap-1">
      <Said view={view} />
      {folder?.kind === "refused" && (
        <div className="self-start">
          <AskHome
            machine={machine}
            handed={handed}
            topic={{
              kind: "refused",
              name: "Your folder",
              reason: folder.why,
              source: "",
            }}
          />
        </div>
      )}
      <Lines view={view} machine={machine} handed={handed} />
    </div>
  );
}

export function YourFolderRows({
  place,
  value,
  children,
}: {
  readonly place: Extract<YourFolderPlace, { kind: "here" }>;
  readonly value: Json;
  readonly children: ReactNode;
}) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const reading = useYourFolder(place.read, value, NEVER_SETTLED, box);
  return (
    <div
      ref={setBox}
      data-your-folder={place.machine}
      className="flex flex-col gap-1"
    >
      {children}
      <Details reading={reading} machine={place.machine} />
      {takesPlugins(reading) ? (
        <Plugins
          machine={place.machine}
          calls={place.plugins}
          rows={yourPluginsView(reading)}
        />
      ) : null}
    </div>
  );
}

export function HandedFolder({ place }: { readonly place: YourFolderPlace }) {
  if (place.kind === "none") return null;
  return <HandedRows place={place} />;
}

function HandedRows({
  place,
}: {
  readonly place: Extract<YourFolderPlace, { kind: "here" }>;
}) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const reading = useYourFolder(place.read, null, NAMED_HERE, box);
  if (
    reading.kind === "reading" ||
    (reading.kind === "read" && reading.folder.from === "here")
  )
    return null;
  return (
    <section
      ref={setBox}
      aria-label="Your folder"
      data-your-folder={place.machine}
      className="flex flex-col gap-1 py-2"
    >
      <div className={ROW}>
        <span className="font-medium">Your folder</span>
      </div>
      <Details reading={reading} machine={place.machine} />
    </section>
  );
}
