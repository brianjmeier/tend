import { useEffect, useState, type ReactNode } from "react";
import { byReviewPriority } from "../../../../../../toolkits/reviewers/ownership";
import { githubProjectOf } from "../../../../../../packages/world/src/github";
import {
  SettingId,
  isRecord,
  type ComparedSettings,
  type Json,
  type ListedSetting,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { type Confirmed, Confirm } from "../../../kit/confirm";
import { Icon } from "../../../kit/icons";
import { Switch } from "../../../kit/switch";
import { labelledPress } from "../../../kit/primitives";
import { Note } from "../../../settings/note";
import { isHere, shown, type Edit } from "../../../settings/edits";
import { Group } from "../../../settings/group";
import type { Held } from "../../../settings/readers";
import { FIELD, ROW, ROW_LINE, SETTING } from "../../../settings/row";
import { RowLabel } from "../../../settings/row-label";
import { AUTO_FOR, WATCH_HERE, PROGRESS } from "../../../settings/topics";
import type { DeclaredState } from "../../../settings/use-declared";
import type { GardenRowAt } from "../../../settings/row-at";
import { useLive } from "../../live";
import type { SectionCalls } from "../../settings-port";
import type { SettingsAt } from "../settingrow/settingrow";

const onOff = (on: boolean) => (on ? "On" : "Off");

const GUARDIANS = "reviewers.guardians";
export const reviewRows = [
  WATCH_HERE,
  AUTO_FOR,
  PROGRESS,
  GUARDIANS,
  "reviewers.autoReview",
];

const atGarden = (garden: TendyId, state: Held, id: string) => {
  if (state.listing.kind !== "read") return null;
  const listed = state.listing.listed.find((one) => one.setting.id === id);
  if (!listed) return null;
  const here = { kind: "chosen" as const, at: garden };
  const current = shown(listed, state.edits.get(listed.setting.id), here);
  return { listed, here: isHere(current.from, here), ...current };
};

const ORIGIN = "repository.github";
const fields = [WATCH_HERE, AUTO_FOR, PROGRESS, GUARDIANS, ORIGIN].map((id) =>
  SettingId.spelled(id),
);
export function repositoryName(address: string): string | null {
  const parsed = githubProjectOf(address);
  return parsed ? parsed.owner + "/" + parsed.name : null;
}

function facts(
  garden: TendyId,
  values: ComparedSettings["values"],
  repo: string,
) {
  const watch = values.find((v) => v.id === WATCH_HERE);
  const choice = values.find((v) => v.id === AUTO_FOR);
  const guardians = values.find((v) => v.id === GUARDIANS);
  const progress = values.find((v) => v.id === PROGRESS);
  const here = { kind: "chosen" as const, at: garden };
  const repository = values.find((v) => v.id === "repository")?.value;
  const address = typeof repository === "string" ? repository : repo;
  const origin = values.find((v) => v.id === ORIGIN)?.value;
  const slug =
    repositoryName(address) ??
    (address.startsWith("/") &&
    isRecord(origin) &&
    origin.address === address &&
    typeof origin.project === "string"
      ? origin.project
      : null);
  const allowed =
    choice &&
    isHere(choice.from, here) &&
    typeof choice.value === "string" &&
    choice.value !== "off"
      ? choice.value
      : null;
  const watching = watch && isHere(watch.from, here) && watch.value === true;
  const automatic =
    !!watching && !!slug && slug.toLowerCase() === allowed?.toLowerCase();
  return {
    watch,
    choice,
    unknown: !choice || choice.from.kind === "unheard",
    progress,
    guardians,
    address,
    slug,
    allowed,
    watching,
    automatic,
  };
}

type Status = ReturnType<typeof facts>;
type Watched = {
  readonly id: TendyId;
  readonly name: string;
  readonly status: Status;
  readonly paused: boolean;
  readonly automatic: boolean;
  readonly machine: string;
};
const source = (at: GardenRowAt, one: ListedSetting) =>
  one.above.kind === "chosen" ? at.nameOf(one.above.at) : "Home";

function ChoiceRow({
  one,
  state,
  children,
  label,
  description,
}: {
  readonly one: ListedSetting;
  readonly state: DeclaredState;
  readonly children: ReactNode;
  readonly label: string;
  readonly description: string;
}) {
  return (
    <div data-setting={one.setting.id} className={SETTING}>
      <div className={ROW_LINE + " flex-wrap"}>
        <RowLabel label={label} sub={description} />
        {children}
      </div>
      <Note notice={state.notes.get(one.setting.id) ?? null} />
    </div>
  );
}

function AutoReview({
  unavailable,
  owner,
  at,
  state,
  status,
}: {
  readonly at: GardenRowAt;
  readonly state: DeclaredState;
  readonly status: Status;
  readonly owner: Watched | null;
  readonly unavailable: string | null;
}) {
  const [asked, ask] = useState<{
    address: string;
    slug: string | null;
    revoke: boolean;
    allowed: string | null;
    write: DeclaredState["write"];
  } | null>(null);
  const [name, type] = useState("");
  const choice = atGarden(at.here.at, state, AUTO_FOR);
  const { watching, slug, allowed, address, automatic } = status;
  if (!choice || status.unknown || (!watching && !allowed)) return null;
  const target = slug ?? name.trim();
  const label = "Automatic reviews";
  const revoke = asked?.revoke === true;
  const grant =
    !owner &&
    !unavailable &&
    watching &&
    !!address &&
    (!allowed || (!!slug && !automatic));
  const confirm = (revoke: boolean) => {
    type("");
    ask({ address, slug, allowed, write: state.write, revoke });
  };
  const changed =
    asked &&
    (asked.address !== address ||
      asked.slug !== slug ||
      asked.allowed !== allowed);
  const message =
    owner || unavailable
      ? allowed
        ? `${at.name} keeps permission for ${allowed}.`
        : `${at.name} can’t start reviews automatically.`
      : !watching
        ? "Watching is off. You can still revoke the permission for " +
          allowed +
          "."
        : automatic
          ? "Only for " +
            slug +
            ". Tend can start and post reviews in your name."
          : allowed
            ? "Permission is limited to " +
              allowed +
              ". " +
              (slug
                ? "Automatic reviews are off for " + slug + "."
                : "Tend checks the GitHub origin before each review.")
            : "Manual only. Start each review on the garden’s board. The Reviewer can then post in your name.";
  return (
    <ChoiceRow
      one={choice.listed}
      state={state}
      label={label}
      description={message}
    >
      {!address && !allowed && (
        <span className="text-meta text-muted">Choose a repository first</span>
      )}
      {allowed && (
        <button
          className={labelledPress("quiet")}
          type="button"
          onClick={() => confirm(true)}
        >
          {grant ? "Revoke " + allowed : "Turn off"}
        </button>
      )}
      {grant && (
        <button
          className={labelledPress("quiet")}
          type="button"
          onClick={() => confirm(false)}
        >
          Turn on
        </button>
      )}
      {asked && (
        <Confirm
          title={
            revoke ? "Turn off automatic reviews?" : "Allow automatic reviews?"
          }
          verb={revoke ? "Turn off" : "Turn on"}
          icon="comment"
          press="primary"
          onConfirm={
            changed ||
            (!revoke && !grant) ||
            (!revoke && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(target))
              ? null
              : (by) => {
                  ask(null);
                  void asked.write(choice.listed.setting, {
                    kind: "confirmed",
                    edit: { kind: "value", value: revoke ? "off" : target },
                    by,
                  });
                }
          }
          onCancel={() => ask(null)}
        >
          {changed ? (
            "The repository or its permission changed. Cancel and check the current settings."
          ) : revoke ? (
            <p>
              {at.name} will review pull requests in {allowed} only when asked.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {slug ? (
                <span>
                  {at.name} will automatically review pull requests in{" "}
                  <strong>{slug}</strong>.
                </span>
              ) : (
                <label className="flex min-w-0 flex-col gap-1">
                  GitHub repository for {address}
                  <input
                    aria-label="GitHub repository"
                    placeholder="owner/repository"
                    className={FIELD}
                    value={name}
                    onChange={(e) => type(e.target.value)}
                  />
                  <span className="text-meta">
                    Tend checks this name against the folder’s GitHub origin.
                  </span>
                </label>
              )}
              <span>
                This allows public reviews in your name. It does not give
                permission for any other repository.
              </span>
            </div>
          )}
        </Confirm>
      )}
    </ChoiceRow>
  );
}

function ReviewPreference({
  field,
  at,
  state,
  watched,
  pending,
}: {
  readonly at: GardenRowAt;
  readonly state: DeclaredState;
  readonly field: "progress" | "guardians";
  readonly watched: readonly Watched[];
  readonly pending: number;
}) {
  const [approval, ask] = useState<{
    edit: Edit;
    write: DeclaredState["write"];
  } | null>(null);
  const progress = field === "progress";
  const live = atGarden(at.here.at, state, progress ? PROGRESS : GUARDIANS);
  if (!live) return null;
  const { listed, here, value } = live;
  const label = progress
    ? "Live progress on GitHub"
    : "Ask guardians to review";
  const control = listed.setting.control;
  const options = control.kind === "select" ? control.options : null;
  const words = (v: Json | undefined) =>
    options
      ? (options.find((o) => o.value === v)?.words ?? "Unavailable")
      : onOff(v === true);
  const home = at.marks === "home";
  const parent = source(at, listed);
  const enabled = value === true;
  const following: Watched[] = [];
  const own: Watched[] = [];
  for (const row of watched) {
    const from = row.status[field]?.from;
    if (!from) continue;
    if (
      from.kind === "default" ||
      (from.kind === "chosen" && from.at === at.here.at)
    )
      following.push(row);
    else own.push(row);
  }
  const commit = (edit: Edit) => {
    if (home || listed.critical !== null) ask({ edit, write: state.write });
    else void state.write(listed.setting, edit);
  };
  const change = (by: Confirmed) => {
    if (approval)
      void approval.write(listed.setting, {
        kind: "confirmed",
        edit: approval.edit,
        by,
      });
    ask(null);
  };
  const follow =
    "Follow " +
    parent +
    " · " +
    (listed.above.kind === "unheard"
      ? "Unavailable"
      : words(listed.aboveValue));
  return (
    <ChoiceRow
      one={listed}
      state={state}
      label={label}
      description={
        (progress ? "Public checklist during a review. " : "") +
        (home
          ? pending
            ? "Some gardens have not answered."
            : following.length +
              (following.length === 1
                ? " garden follows Home"
                : " gardens follow Home") +
              " · " +
              own.length +
              (own.length === 1 ? " override" : " overrides")
          : here
            ? "Set for " + at.name
            : "From " + parent)
      }
    >
      {home && progress ? (
        <Switch
          label={label}
          on={enabled}
          onFlip={(next) => commit({ kind: "value", value: next })}
        />
      ) : (
        <select
          className={FIELD + " max-w-full"}
          aria-label={label}
          value={
            home || here
              ? options
                ? String(value)
                : enabled
                  ? "on"
                  : "off"
              : "follow"
          }
          onChange={(event) => {
            const next = event.target.value;
            commit(
              next === "follow"
                ? { kind: "default" }
                : { kind: "value", value: options ? next : next === "on" },
            );
          }}
        >
          {!home && (
            <option value="follow" disabled={listed.above.kind === "unheard"}>
              {follow}
            </option>
          )}
          {options ? (
            options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.words}
              </option>
            ))
          ) : (
            <>
              <option value="on">Always on</option>
              <option value="off">Always off</option>
            </>
          )}
        </select>
      )}
      {approval && (
        <Confirm
          title={
            (progress
              ? "Change live progress in "
              : "Change guardian reviews in ") +
            at.name +
            "?"
          }
          verb="Save"
          icon="comment"
          press="primary"
          onConfirm={change}
          onCancel={() => ask(null)}
        >
          <div className="flex flex-col gap-3">
            <p className="m-0">
              {progress ? (
                <>
                  Tend{" "}
                  {(approval.edit.kind === "default"
                    ? listed.aboveValue
                    : approval.edit.value) === true
                    ? "will post and update a public checklist in your name on GitHub."
                    : "will stop posting live review updates on GitHub."}
                </>
              ) : (
                <>
                  Ask guardians to review ·{" "}
                  {words(
                    approval.edit.kind === "default"
                      ? listed.aboveValue
                      : approval.edit.value,
                  )}
                </>
              )}
            </p>
            {home ? (
              <>
                <span>
                  {following.length
                    ? "Uses this default · " +
                      following.map((g) => g.name).join(", ")
                    : "No known review gardens follow Home."}
                </span>
                {own.map((g) => (
                  <span key={g.id}>
                    {g.name} ·{" "}
                    {options
                      ? words(g.status[field]?.value)
                      : "Always " + words(g.status[field]?.value).toLowerCase()}
                  </span>
                ))}
                {pending > 0 && (
                  <span>
                    {pending} gardens have not answered. They may also follow
                    Home.
                  </span>
                )}
              </>
            ) : (
              <span>
                {approval.edit.kind === "default"
                  ? follow
                  : at.name +
                    " keeps this choice even if " +
                    parent +
                    " changes."}
              </span>
            )}
          </div>
        </Confirm>
      )}
    </ChoiceRow>
  );
}

export function ReviewSettings({
  at,
  garden,
  state,
  open,
  compare,
}: {
  readonly at: SettingsAt;
  readonly garden: TendyId;
  readonly state: DeclaredState;
  readonly open: (garden: TendyId, topic: string) => void;
  readonly compare: SectionCalls["compare"];
}) {
  const { data } = useLive();
  const [answers, setAnswers] = useState<readonly ComparedSettings[] | null>();
  const [showHome, selectHome] = useState(false);
  const home = at.facts.home;
  const isHome = garden === home;
  const rowAt = at.places.rowAtOf(garden);
  const repositories = new Map(
    data.repositories.map((row) => [row.garden, row.repository]),
  );
  const local =
    state.listing.kind === "read"
      ? state.listing.listed.map((one) => ({
          id: one.setting.id,
          ...shown(one, state.edits.get(one.setting.id), rowAt.here),
        }))
      : [];
  const byGarden = new Map(answers?.map((one) => [one.garden, one.values]));
  const origins = byGarden.get(garden)?.filter((v) => v.id === ORIGIN) ?? [];
  const status = facts(
    garden,
    [...local, ...origins],
    repositories.get(garden) ?? "",
  );
  const read = !!status.watch;
  useEffect(() => {
    if (!read) return;
    let active = true;
    void compare(fields).then(
      (value) => {
        if (active) setAnswers(value);
      },
      () => {
        if (active) setAnswers(null);
      },
    );
    return () => {
      active = false;
    };
  }, [read, compare, state.listing, garden]);
  if (!status.watch && !status.choice && !status.progress && !status.guardians)
    return null;
  const unavailable = new Map<TendyId, string>();
  for (const { id, holds } of data.tendies) {
    if (!holds) unavailable.set(id, "Review status unknown");
    else if (!holds.toolkits.some((one) => one.toolkit === "reviewers"))
      unavailable.set(id, "Reviewers not set up");
    else if (holds.looking.kind === "stopped")
      unavailable.set(id, "Listeners off");
  }
  const machines = new Map(data.tendies.map((t) => [t.id, t.machine]));
  const watched: Watched[] = [];
  let pending = 0;
  for (const g of [{ id: home, name: "Home" }, ...at.facts.known]) {
    const values = byGarden.get(g.id);
    if (
      garden !== g.id &&
      (!values ||
        values.some((v) => v.id !== AUTO_FOR && v.from.kind === "unheard"))
    ) {
      pending++;
      continue;
    }
    const details =
      garden === g.id
        ? status
        : facts(g.id, values ?? [], repositories.get(g.id) ?? "");
    if (details.watching)
      watched.push({
        id: g.id,
        name: g.name,
        status: details,
        automatic: details.automatic,
        paused: unavailable.has(g.id),
        machine: machines.get(g.id) ?? g.id,
      });
  }
  const watch = atGarden(garden, state, WATCH_HERE);
  const legacy = status.unknown
    ? atGarden(garden, state, "reviewers.autoReview")
    : null;
  const groups = new Map<string, Watched[]>();
  for (const row of watched) {
    const key = row.status.slug
      ? `${row.machine}:${row.status.slug.toLowerCase()}`
      : row.id;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const projects = [...groups.values()].map((rows) =>
    rows.sort(byReviewPriority),
  );
  const owners = projects.map((rows) => rows[0]!);
  const owner = projects.find((rows) =>
    rows.some((row) => row.id === garden),
  )?.[0];
  const other = owner && !owner.paused && owner.id !== garden ? owner : null;
  const unknown = owners.filter((row) => row.status.unknown).length;
  const unverified = owners.filter((row) => !row.status.slug).length;
  const active = owners.filter((row) => row.automatic && !row.paused).length;
  const count = owners.filter((row) => !!row.status.slug && !row.paused).length;
  const slugs = owners.flatMap((row) =>
    row.status.slug ? [row.status.slug.toLowerCase()] : [],
  );
  const separate = new Set(slugs).size !== slugs.length;
  const visit = (id: TendyId) =>
    id === home && isHome ? selectHome((v) => !v) : open(id, "pullRequests");
  return (
    <>
      {status.unknown && status.watch && (
        <p role="status" className="m-0 text-ui text-muted">
          {legacy
            ? "This machine uses the old Auto Review switch."
            : "Automatic review permission is unknown."}{" "}
          Update Tend on this machine to manage reviews by repository.
        </p>
      )}
      {legacy && (
        <Group level="h3" name="Previous version" note={null}>
          <ChoiceRow
            label="Old Auto Review"
            one={legacy.listed}
            state={state}
            description={
              legacy.from.kind === "unheard"
                ? "The old setting is unavailable."
                : legacy.value === true
                  ? "Auto Review is on. This machine may still post reviews in your name."
                  : "Auto Review is off."
            }
          >
            {legacy.value === true && legacy.from.kind !== "unheard" && (
              <button
                type="button"
                className={labelledPress("quiet")}
                onClick={() =>
                  void state.write(legacy.listed.setting, {
                    kind: "value",
                    value: false,
                  })
                }
              >
                Turn off old Auto Review
              </button>
            )}
          </ChoiceRow>
        </Group>
      )}
      {isHome && status.watch && (
        <div data-setting={showHome ? undefined : AUTO_FOR}>
          <div data-setting={showHome ? undefined : WATCH_HERE}>
            <Group
              level="h3"
              name="Repositories"
              note={
                pending
                  ? answers === undefined
                    ? "Checking gardens…"
                    : pending + " unavailable"
                  : unknown
                    ? count + " watched · " + unknown + " unknown"
                    : active +
                      " automatic · " +
                      count +
                      " watched" +
                      (unverified ? ` · ${unverified} unverified` : "") +
                      (separate ? " · Each machine reviews independently" : "")
              }
            >
              {projects.flatMap((rows) =>
                rows.map(({ id, name, status: s, machine }, index) => (
                  <button
                    key={id}
                    type="button"
                    className={
                      ROW +
                      " w-full text-left hover:bg-hover [&>[data-row-label]]:min-w-0 @max-[500px]/settings:gap-x-2"
                    }
                    aria-expanded={id === home ? showHome : undefined}
                    onClick={() => visit(id)}
                  >
                    {index ? (
                      <span className="w-8 shrink-0 @max-[360px]/settings:hidden" />
                    ) : (
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-selected text-accent-text @max-[360px]/settings:hidden">
                        <Icon name="sprout" size={17} />
                      </span>
                    )}
                    <RowLabel
                      label={
                        index
                          ? (unavailable.has(id)
                              ? "Settings in "
                              : "Also watched in ") + name
                          : s.slug || s.address || name
                      }
                      sub={[
                        index
                          ? rows[0]!.paused
                            ? "Paused"
                            : `Handled by ${rows[0]!.name}`
                          : name,
                        s.address.startsWith("/") && s.slug ? s.address : null,
                        at.facts.machines.find((m) => m.value === machine)
                          ?.label ?? machine,
                        (index ? name + " progress " : "GitHub progress ") +
                          onOff(s.progress?.value === true).toLowerCase(),
                        unavailable.get(id) ?? null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                    {!index && (
                      <span
                        className={
                          s.automatic && !unavailable.has(id)
                            ? "flex shrink-0 items-center gap-1.5 text-meta font-medium text-accent-text"
                            : "shrink-0 text-meta text-muted"
                        }
                      >
                        {s.automatic && !unavailable.has(id) && (
                          <span className="size-1.5 rounded-full bg-accent" />
                        )}
                        {s.unknown
                          ? "Unknown"
                          : unavailable.has(id)
                            ? "Paused"
                            : s.automatic
                              ? "Automatic"
                              : !s.address
                                ? "No repository"
                                : !s.slug
                                  ? "Check origin"
                                  : "Manual only"}
                      </span>
                    )}
                    <Icon name="chevron_r" size={15} />
                  </button>
                )),
              )}
              {!watched.length && (
                <div className={ROW}>
                  {pending
                    ? answers === undefined
                      ? "Checking review gardens…"
                      : "Some settings are unavailable. Open a garden to check its choices."
                    : "No garden is set to watch a repository."}
                </div>
              )}
              <div className={ROW + " flex-wrap"}>
                <Icon name="plus" size={15} />
                <RowLabel
                  label="Set up or change reviews"
                  sub="Open a garden to choose its repository and review permissions."
                />
                <select
                  className={FIELD + " max-w-full"}
                  aria-label="Set up reviews for a garden"
                  value=""
                  onChange={(e) => {
                    const id = e.target.value;
                    if (id === home) selectHome(true);
                    else {
                      const g = at.facts.gardens.find((g) => g.id === id);
                      if (g) open(g.id, "pullRequests");
                    }
                  }}
                >
                  <option value="" disabled>
                    Open garden settings
                  </option>
                  <option value={home}>Home</option>
                  {at.facts.gardens.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </Group>
          </div>
        </div>
      )}
      {watch && (!isHome || showHome) && (
        <Group
          level="h3"
          name={"Pull requests · " + (isHome ? "Home" : rowAt.name)}
          note={
            [
              status.slug,
              status.address.startsWith("/") ? status.address : null,
            ]
              .filter(Boolean)
              .join(" · ") ||
            status.address ||
            "No repository selected"
          }
        >
          <ChoiceRow
            one={watch.listed}
            state={state}
            label="Watch pull requests"
            description={
              unavailable.has(garden) && status.watching
                ? `${unavailable.get(garden)}. This garden is not checking for pull requests.`
                : other
                  ? `Requests go to ${other.name}. This watch is on standby.`
                  : !status.watching && status.unknown
                    ? "Update the linked machine before resuming reviews."
                    : !status.watching && status.allowed
                      ? "Watching again restores automatic reviews for " +
                        status.allowed +
                        "."
                      : "Watch for new pull requests in this garden."
            }
          >
            {(status.watching || !status.unknown) && (
              <Switch
                label="Watch pull requests"
                on={!!status.watching}
                onFlip={(on) =>
                  void state.write(watch.listed.setting, {
                    kind: "value",
                    value: on,
                  })
                }
              />
            )}
          </ChoiceRow>
          {other && (
            <button
              type="button"
              className={
                ROW + " w-full text-left text-accent-text hover:bg-hover"
              }
              onClick={() => visit(other.id)}
            >
              Open {other.name} settings
              <Icon name="chevron_r" size={14} />
            </button>
          )}
          <AutoReview
            key={garden}
            state={state}
            at={rowAt}
            status={status}
            owner={other}
            unavailable={unavailable.get(garden) ?? null}
          />
          <button
            type="button"
            className={
              ROW + " w-full text-left text-accent-text hover:bg-hover"
            }
            onClick={() => open(garden, "repositories")}
          >
            <RowLabel
              label={status.address ? "Change repository" : "Choose repository"}
              sub={null}
            />
            <Icon name="chevron_r" size={14} />
          </button>
        </Group>
      )}
      {(status.progress || status.guardians) && (
        <Group
          level="h3"
          name={isHome ? "Home defaults" : "Review preferences"}
          note={
            isHome
              ? "For Home and gardens that follow it. Does not enable automatic reviews."
              : null
          }
        >
          {(["progress", "guardians"] as const).map((field) => (
            <ReviewPreference
              key={field}
              field={field}
              at={rowAt}
              state={state}
              watched={watched.filter((g) => g.id !== home)}
              pending={pending}
            />
          ))}
        </Group>
      )}
    </>
  );
}
