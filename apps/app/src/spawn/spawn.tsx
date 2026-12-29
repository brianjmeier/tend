import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import {
  GARDEN_WORKS,
  type Picked,
  type ProviderChoice,
  type RoleId,
  type StartWorks,
} from "../../../../packages/protocol/src/index";
import {
  NEW_TENDY,
  type Choice,
  type Offered,
  type RoleOn,
} from "../../../../packages/view/src/index";
import {
  repositoryName,
  repositoryNeeded,
  type SpawnRepository,
} from "../../../../packages/view/src/repository";
import { cx, Icon } from "../kit/icons";
import { catalogRows } from "../kit/provider-picker";
import { IntakeChoice, type Submits, IntakeLine } from "../kit/intake";
import type { DraftPlace } from "../shell/garden-draft";
import { NOTICE_LOOK, noticeRole, type Notice } from "../kit/refusal";
import {
  choiceClass,
  COMPOSER_BOX,
  FOCUS_RING,
  LABELLED_PRESS,
  Press,
  pressClass,
} from "../kit/primitives";
import { NoticePlace } from "../notice-place";
import { fromPress } from "../kit/dropdown";
import {
  ChosenRoute,
  NO_LADDER,
  NOT_STARTED,
  OPENS_ON_ROUTE,
  pickedWords,
  RoutePicker,
  type PickerHost,
  type Picks,
  type RouteChoice,
} from "../kit/route-picker";
import { kindIn } from "../kit/program-mark";
import type { MovedBy } from "../screen/moved-by";
import {
  FolderPicker,
  type FolderLook,
  type FoldersOn,
} from "../kit/folder-picker";
import { useTouched } from "../screen/on-screen";
import { returnKeyOn } from "../composer/keys";
import { useRoutePicks, type ReadPicks } from "./use-route-picks";

export type Given =
  | { readonly kind: "none" }
  | {
      readonly kind: "chosen";
      readonly at: string;
      readonly repository: boolean;
      readonly works: "worktree" | "folder";
    };

export const NOTHING_GIVEN: Given = { kind: "none" };

export type Draft = {
  readonly modelChoice?: ProviderChoice;
  readonly role: RoleId | null;
  readonly machine: string;
  readonly name: string;
  readonly brief: string;
  readonly given: Given;
  readonly choice: RouteChoice | null;
};

export type Unstarted = {
  readonly draft: Draft;
  readonly notice: Notice | null;
};

export type { ReadPicks } from "./use-route-picks";

export const PEEK = new URL("./tendy-peek.webp", import.meta.url).href;

const PICKER_TITLE = "What the new Tendy runs on";

const FOLDER_TITLE = "The folder the new Tendy works in";

const WORKS_AS: readonly {
  readonly works: "worktree" | "folder";
  readonly words: string;
}[] = [
  { works: "worktree", words: "A worktree of it" },
  { works: "folder", words: "The folder itself" },
];

const inWorktree = (
  given: Extract<Given, { readonly kind: "chosen" }>,
  repository: SpawnRepository,
): boolean => given.repository && repository.kind !== "folder";

const worksOf = (given: Given, repository: SpawnRepository): StartWorks => {
  if (given.kind === "none") return GARDEN_WORKS;
  return inWorktree(given, repository) && given.works === "worktree"
    ? { kind: "repository", repository: given.at }
    : { kind: "folder", at: given.at };
};

const unchosenWords = (repository: SpawnRepository): string =>
  repository.kind === "folder"
    ? "Works in a folder of its own"
    : repository.words;

const choiceWords = (choice: RouteChoice | null, picks: Picks): string => {
  if (picks.kind === "reading") return "Reading…";
  if (choice === null) return "Choose a program";
  if (choice.kind === "picked")
    return pickedWords(
      choice.picked,
      picks.kind === "read" ? picks.pickable.entries : [],
    );
  if (choice.kind === "model")
    return [choice.model, choice.effort, choice.pool]
      .filter((one) => one !== null)
      .join(" · ");
  return choice.kind === "garden" ? "The garden's fallbacks" : choice.ladder;
};

const choiceKind = (choice: RouteChoice | null, picks: Picks): string | null =>
  choice !== null && choice.kind === "picked" && picks.kind === "read"
    ? kindIn(picks.pickable.entries, choice.picked.program)
    : null;

const routeOf = (choice: RouteChoice | null): Picked | null =>
  choice !== null && choice.kind === "picked" ? choice.picked : null;

const listed = (missing: readonly string[]): string =>
  missing.length === 1
    ? missing[0]!
    : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;

const programsWait = (picks: Picks, machine: string): string | null => {
  if (picks.kind === "reading")
    return "Start waits while the programs are read.";
  if (picks.kind === "refused")
    return "Start waits: the programs could not be read.";
  return picks.pickable.ladders.length === 0 &&
    picks.pickable.entries.every((entry) => !entry.on)
    ? `Start waits: no program is on for ${machine}.`
    : null;
};

const startWaits = (
  programs: string | null,
  missing: readonly { readonly words: string; readonly is: boolean }[],
): Submits => {
  if (programs !== null) return { kind: "waits", words: programs };
  const named = missing.filter((each) => each.is).map((each) => each.words);
  return named.length === 0
    ? { kind: "ready" }
    : { kind: "waits", words: `Start waits for ${listed(named)}.` };
};

function FolderChosen({
  given,
  offered,
  onWorks,
}: {
  readonly given: Extract<Given, { readonly kind: "chosen" }>;
  readonly offered: boolean;
  readonly onWorks: (works: "worktree" | "folder") => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="flex min-w-0 items-baseline gap-2">
        <span
          data-repository-name=""
          className="flex-none text-meta font-medium text-ink"
        >
          {repositoryName(given.at)}
        </span>
        <span
          title={given.at}
          className="min-w-0 truncate font-mono text-meta text-muted"
        >
          {given.at}
        </span>
      </span>
      {offered ? (
        <div
          role="radiogroup"
          aria-label="How it works in the folder"
          className="flex min-w-0 flex-wrap gap-1.5"
        >
          {WORKS_AS.map((one) => (
            <button
              key={one.works}
              type="button"
              role="radio"
              aria-checked={given.works === one.works}
              className={choiceClass(given.works === one.works)}
              onClick={() => onWorks(one.works)}
            >
              {one.words}
            </button>
          ))}
        </div>
      ) : (
        <span className="text-meta text-muted">The folder as it is</span>
      )}
    </div>
  );
}

export function SpawnComposer({
  location,
  onDraft,
  onHide,
  garden,
  rolesOf,
  machines,
  machineNamed,
  machine,
  unstarted,
  readPicks,
  host,
  repositoryOf,
  foldersOn,
  lookFolder,
  onSettings,
  onStart,
  onCancel,
}: {
  readonly location: DraftPlace | null;
  readonly onDraft: (draft: Draft) => void;
  readonly onHide: () => void;
  readonly garden: string;
  readonly rolesOf: (machine: string) => Offered;
  readonly machines: readonly Choice<string>[];
  readonly machineNamed: (machine: string) => string;
  readonly machine: string;
  readonly unstarted: Unstarted | null;
  readonly readPicks: ReadPicks;
  readonly host: PickerHost;
  readonly repositoryOf: (on: RoleOn) => SpawnRepository;
  readonly foldersOn: (machine: string) => FoldersOn;
  readonly lookFolder: (machine: string, at: string) => Promise<FolderLook>;
  readonly onSettings: () => void;
  readonly onStart: (
    role: RoleId,
    name: string | null,
    brief: string,
    machine: string,
    route: Picked | null,
    works: StartWorks,
    draft: Draft,
    by: MovedBy,
  ) => void;
  readonly onCancel: () => void;
}) {
  const kept = unstarted?.draft ?? null;
  const [chosen, setChosen] = useState<RoleId | null>(
    kept === null ? rolesOf(machine).first : kept.role,
  );
  const [on, setOn] = useState(kept?.machine ?? machine);
  const [modelChoice, setModelChoice] = useState<ProviderChoice | undefined>(
    kept?.modelChoice,
  );
  const roles = rolesOf(on).roles;
  const role = roles.find((each) => each.value === chosen) ?? null;
  const roleWords = role === null ? "Choose a role" : role.label;
  const switchTo = (next: string) => {
    const offered = rolesOf(next);
    setOn(next);
    setModelChoice(undefined);
    unchosen();
    if (!offered.roles.some((each) => each.value === chosen))
      setChosen(offered.first);
  };
  const place = machines.find((each) => each.value === on) ?? null;
  const [name, setName] = useState(kept?.name ?? "");
  const [brief, setBrief] = useState(kept?.brief ?? "");
  const [picking, setPicking] = useState(false);
  const [given, setGiven] = useState<Given>(kept?.given ?? NOTHING_GIVEN);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const takes = useRef(0);
  const [choosing, setChoosing] = useState(false);
  const unchosen = () => {
    takes.current += 1;
    setGiven(NOTHING_GIVEN);
    setTrouble(null);
    setReading(false);
  };
  const take = (path: string) => {
    setChoosing(false);
    takes.current += 1;
    const mine = takes.current;
    setReading(true);
    void lookFolder(on, path).then((answer) => {
      if (takes.current !== mine) return;
      setReading(false);
      if (answer.kind === "refused") {
        setTrouble(answer.why);
        return;
      }
      setTrouble(null);
      const repository = answer.folder.kind === "repository";
      setGiven({
        kind: "chosen",
        at: answer.folder.at,
        repository,
        works: repository ? "worktree" : "folder",
      });
    });
  };
  const hint = useId();
  const returnKey = returnKeyOn(useTouched());
  const purpose = brief.trim();
  const asking = role?.value ?? null;
  const {
    picks,
    choice,
    choose: setChoice,
  } = useRoutePicks(readPicks, asking, on, kept?.choice ?? null);
  useLayoutEffect(() => {
    onDraft({
      role: chosen,
      machine: on,
      name,
      brief,
      given,
      choice,
      ...(modelChoice ? { modelChoice } : {}),
    });
  }, [chosen, on, name, brief, given, choice, modelChoice, onDraft]);
  const repository: SpawnRepository =
    role === null
      ? { kind: "folder" }
      : repositoryOf({ machine: on, role: role.value });
  const submits = startWaits(
    role === null ? null : programsWait(picks, machineNamed(on)),
    [
      { words: "a role", is: role === null },
      { words: "a program to run on", is: role !== null && choice === null },
      {
        words: "a folder",
        is: !reading && repositoryNeeded(repository, given.kind === "chosen"),
      },
      { words: "the folder to be read", is: reading },
      { words: "what it is for", is: purpose === "" },
    ],
  );
  const start = (by: MovedBy) => {
    if (role === null || submits.kind === "waits") return;
    onStart(
      role.value,
      name.trim() === "" ? null : name,
      purpose,
      on,
      routeOf(choice),
      worksOf(given, repository),
      {
        role: role.value,
        machine: on,
        name,
        brief,
        given,
        choice,
        ...(modelChoice ? { modelChoice } : {}),
      },
      by,
    );
  };
  const providerOptions =
    picks.kind === "read" && picks.options?.providers ? picks.options : null;
  const effective = modelChoice?.model
    ? modelChoice
    : providerOptions?.providers?.defaults;
  const words = providerOptions
    ? effective?.model
      ? [
          catalogRows(providerOptions).find((m) => m.id === effective.model)
            ?.name ?? effective.model,
          effective.effort,
        ]
          .filter(Boolean)
          .join(" · ")
      : "Use default"
    : choiceWords(choice, picks);
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      (event.defaultPrevented && event.key !== "Escape") ||
      picking ||
      choosing
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onHide();
    }
    if (
      event.key === "Enter" &&
      (event.metaKey ||
        event.ctrlKey ||
        (event.target instanceof Element &&
          event.target.tagName === "TEXTAREA" &&
          returnKey === "send" &&
          !event.shiftKey &&
          !event.altKey))
    ) {
      event.preventDefault();
      event.stopPropagation();
      start("keys");
    }
  };
  const waiting = submits.kind === "waits";
  return (
    <section
      data-new-garden=""
      aria-label={`${NEW_TENDY} in ${garden}`}
      onKeyDown={keyed}
      className="@container/new flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-paper px-5 py-5 text-ink"
    >
      <header className="mx-auto flex w-full max-w-reading items-center justify-between gap-3">
        <button type="button" onClick={onHide} className={pressClass("ghost")}>
          <Icon name="left" size={16} />
          Back
        </button>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </header>
      <NoticePlace
        stands="beside a message box"
        className="mx-auto w-full max-w-reading flex-1 *:max-h-32"
      />
      <div className="mx-auto my-auto flex w-full max-w-reading flex-col py-6">
        <div className="relative flex min-h-20 items-end justify-center pb-5 text-center @min-[540px]/new:min-h-24">
          <h1 className="sr-only">{name.trim() || NEW_TENDY}</h1>
          <label className="flex w-3/5 max-w-md flex-col gap-1">
            <span className="sr-only">Name</span>
            <input
              type="text"
              title="Leave the name empty for Tend to choose one"
              placeholder={NEW_TENDY}
              value={name}
              onInput={(event) => setName(event.currentTarget.value)}
              className={cx(
                "h-12 min-w-0 rounded-press border-0 bg-transparent px-2 text-center text-garden-title font-semibold text-ink placeholder:text-ink hover:bg-hover focus:bg-surface",
                FOCUS_RING,
              )}
            />
          </label>
          <img
            src={PEEK}
            alt=""
            draggable={false}
            className="pointer-events-none absolute right-[1%] bottom-0 z-10 w-[24%] max-w-44 translate-y-[16%] select-none [view-transition-name:new-peek]"
          />
        </div>
        <div data-composer="" className="min-w-0">
          <div className={cx(COMPOSER_BOX, "[view-transition-name:new-brief]")}>
            <label className="block px-4 pt-3 pb-1">
              <span className="sr-only">What it is for</span>
              <textarea
                autoFocus
                enterKeyHint={returnKey}
                rows={3}
                value={brief}
                onInput={(event) => setBrief(event.currentTarget.value)}
                placeholder="What should this Tendy work on?"
                className="block max-h-[32vh] min-h-24 w-full resize-none border-0 bg-transparent px-1 py-2 text-prose text-ink placeholder:text-faint field-sizing-content outline-none touch:text-touch"
              />
            </label>
            <div
              className={cx(
                "grid min-w-0 grid-cols-1 items-start gap-2 p-3 pt-1 @min-[340px]/new:grid-cols-2 [&>div]:min-w-0",
                machines.length > 1
                  ? "@min-[664px]/new:grid-cols-[1fr_1fr_1.35fr_1.6fr]"
                  : "@min-[540px]/new:grid-cols-[1fr_1fr_1.5fr]",
              )}
            >
              {location === null ? null : (
                <IntakeLine label="Garden">
                  <IntakeChoice
                    label="Garden"
                    value={
                      location.options.find(
                        (one) => one.value === location.parent,
                      )?.label ?? garden
                    }
                    icon="sprout"
                    options={location.options}
                    onChoose={(parent) => {
                      if (parent === location.parent) return;
                      setModelChoice(undefined);
                      unchosen();
                      setChoosing(false);
                      location.change(parent);
                    }}
                  />
                </IntakeLine>
              )}
              <IntakeLine label="Role">
                {roles.length === 0 ? (
                  <span className="text-meta text-muted">
                    No role can be given to a new Tendy.
                  </span>
                ) : (
                  <IntakeChoice
                    label={null}
                    value={roleWords}
                    icon="users"
                    options={roles}
                    onChoose={(next) => {
                      setChosen(next);
                      setModelChoice(undefined);
                    }}
                  />
                )}
              </IntakeLine>
              {machines.length > 1 ? (
                <IntakeLine label="Machine">
                  <IntakeChoice
                    label={null}
                    value={place === null ? on : place.label}
                    icon="machine"
                    options={machines}
                    onChoose={switchTo}
                  />
                </IntakeLine>
              ) : null}
              {role === null ? null : (
                <IntakeLine label="Runs on">
                  <div className="relative min-w-0">
                    <RoutePicker
                      title={PICKER_TITLE}
                      titleRow="drawn"
                      machineNamed={machineNamed(on)}
                      from={fromPress(
                        <button
                          type="button"
                          aria-label={`Runs on: ${words}`}
                          disabled={picks.kind === "reading"}
                          className={cx(
                            LABELLED_PRESS,
                            "w-full max-w-full data-[popup-open]:bg-selected",
                            FOCUS_RING,
                          )}
                        >
                          <ChosenRoute
                            kind={choiceKind(choice, picks)}
                            words={words}
                          />
                        </button>,
                      )}
                      open={picking}
                      onOpenChange={setPicking}
                      picks={picks}
                      chosen={choice}
                      ladders="garden"
                      ladder={NO_LADDER}
                      opens={OPENS_ON_ROUTE}
                      host={host}
                      now={NOT_STARTED}
                      onModel={null}
                      roleName={roleWords}
                      personal={modelChoice ?? null}
                      onProvider={async (value) => {
                        setModelChoice(value ?? undefined);
                        setChoice({ kind: "garden" });
                        return null;
                      }}
                      onChoose={(next) => {
                        setChoice(next);
                        setPicking(false);
                      }}
                      onSettings={onSettings}
                    />
                  </div>
                </IntakeLine>
              )}
            </div>
            {picks.kind === "refused" ? (
              <p role="alert" className="m-0 px-4 pb-2 text-meta text-red">
                {picks.why}
              </p>
            ) : null}
            {picks.kind === "read" && choice === null ? (
              <p className="m-0 px-4 pb-2 text-meta text-muted">
                No Accounts map serves this role here: pick a program for it to
                run on.
              </p>
            ) : null}
            {role === null ? null : (
              <div className="flex min-w-0 flex-wrap items-start gap-2 px-4 pb-3 text-meta text-muted">
                <span className="mt-0.5 flex flex-none">
                  <Icon name="folder" size={14} />
                </span>
                <span className="sr-only">Folder</span>
                <div
                  data-spawn-repository={
                    given.kind === "chosen" ? "chosen" : repository.kind
                  }
                  className="flex min-w-48 flex-1 flex-col gap-1"
                >
                  {given.kind === "chosen" ? (
                    <FolderChosen
                      given={given}
                      offered={inWorktree(given, repository)}
                      onWorks={(works) => setGiven({ ...given, works })}
                    />
                  ) : (
                    <span className="min-w-0 wrap-anywhere">
                      {unchosenWords(repository)}
                    </span>
                  )}
                  {trouble === null ? null : (
                    <span role="alert" className="text-meta text-red">
                      {trouble}
                    </span>
                  )}
                </div>
                <Press
                  kind="quiet"
                  icon="folder"
                  onClick={() => setChoosing(true)}
                >
                  {given.kind === "chosen" ? "Change" : "Choose a folder"}
                </Press>
              </div>
            )}
            {choosing ? (
              <FolderPicker
                title={FOLDER_TITLE}
                value={given.kind === "chosen" ? given.at : ""}
                takes="folder"
                place={foldersOn(on)}
                onTake={take}
                onClose={() => setChoosing(false)}
              />
            ) : null}
            <div className="flex items-center gap-3 border-t border-line p-3">
              <div
                aria-live="polite"
                id={hint}
                className="min-w-0 flex-1 px-1 text-meta text-muted"
              >
                {submits.kind === "waits"
                  ? submits.words
                  : returnKey === "send"
                    ? "Enter to start · Shift + Enter for a new line"
                    : null}
              </div>
              <button
                type="button"
                aria-disabled={waiting || undefined}
                aria-describedby={waiting ? hint : undefined}
                onClick={(event) =>
                  start(event.detail === 0 ? "keys" : "pointer")
                }
                className={cx(
                  pressClass("primary"),
                  "aria-disabled:cursor-default aria-disabled:opacity-40",
                )}
              >
                <Icon name="up" size={16} />
                Start
              </button>
            </div>
          </div>
          {unstarted === null || unstarted.notice === null ? null : (
            <div
              role={noticeRole(unstarted.notice.tone)}
              data-tone={unstarted.notice.tone}
              className={cx(
                "mt-3 whitespace-pre-line text-ui",
                NOTICE_LOOK[unstarted.notice.tone],
              )}
            >
              {unstarted.notice.words}
            </div>
          )}
        </div>
      </div>
      <div className="hidden flex-1 touch:block" />
    </section>
  );
}
