import { Fragment, type ReactNode } from "react";

import {
  SAT_AT_WORDS,
  topicOfSetting,
  type ListedSetting,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { Icon } from "../../../kit/icons";
import { HomeOnHaikuRow } from "../../../settings/home-on-haiku";
import { Group, GROUPS } from "../../../settings/group";
import { isHere, shown } from "../../../settings/edits";
import { Note } from "../../../settings/note";
import type { Topic } from "../../../settings/topics";
import { FIELD, ROW, ROW_LINE, SETTING } from "../../../settings/row";
import { RowLabel } from "../../../settings/row-label";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
} from "../../../settings/readers";
import type { GardenRowAt } from "../../../settings/row-at";
import type { DeclaredState } from "../../../settings/use-declared";
import { OVERLAY_LISTEN } from "../../../overlay/watch";
import { Look } from "../looksection/looksection";
import { onTopic } from "../settings/machines";
import { MachineLinks } from "../machinessection/machinessection";
import { Phones } from "../phonesection/phonesection";
import { SafetyAround } from "../safetysection/safety";
import { Secrets } from "../secretssection/secretssection";
import { ReadAgainRefused } from "../gardensettings/gardensettings";
import { ByKind, routesPicks, standsApart } from "../settingrow/by-kind";
import { Refused, useRouted, type SettingsAt } from "../settingrow/settingrow";
import { type Opened } from "../settings/opened";
import { SignIns } from "../signinssection/signinssection";
import { UpdatesOf } from "../updatessection/updatessection";
import { SectionGroup } from "./settings-section";
import { ReviewSettings, reviewRows } from "./review-settings";

export type Visit = (garden: TendyId, topic: string, row?: string) => void;

const shortNames: Readonly<Record<string, string>> = {
  "pr.landNeedsApproval": "Require approval of the latest commit",
  "pr.readFirst": "Read comments before sending them to a Fixer",
  "pr.followUpsOnceApproved": "Follow up after approval",
  "pr.stackedStayDrafts": "Keep stacked changes in draft",
  "pr.reviewBotOutvotes": "Count bot approval when resolving objections",
  "pr.protectedReviewers": "Reviewers whose objections must stay open",
  "pr.reviewerClearsAddOnly": "Reviewer exception for additive migrations",
  "pr.adrLabel": "Label for decisions that need my approval",
  "pr.hazardPaths": "Paths that need my approval",
  "pr.nothingWithoutYou": "When landing needs my approval",
  "pr.mostFiles": "File limit per pull request",
  "pr.peopleAfterBot": "Ask people after the bot reviews",
  "pr.dismissalListsFindings": "Include findings in dismissal messages",
  "pr.holdMarker": "Review hold marker",
  "pr.holdHours": "Review hold duration",
  "reviewers.guardians": "Ask guardians to review",
  repository: "Working repository",
  "rebuildable.folders": "Folders Tend can delete and rebuild",
  "rebuildable.freeUnder": "Free space threshold for cleanup",
  "snooze.role": "Backyard role",
  "snooze.atOnce": "Snoozed turns at once",
};
export const titleOf = (one: ListedSetting) =>
  shortNames[one.setting.id] ?? one.setting.label;

const groupOf = (topic: Topic, one: ListedSetting) => {
  const id = one.setting.id;
  switch (topic.key) {
    case "pullRequests":
      if (
        [
          "pr.peopleAfterBot",
          "pr.readFirst",
          "pr.followUpsOnceApproved",
          "pr.stackedStayDrafts",
          "pr.mostFiles",
        ].includes(id)
      )
        return "When reviewing";
      if (
        [
          "pr.protectedReviewers",
          "pr.reviewBotOutvotes",
          "pr.holdHours",
          "pr.holdMarker",
          "pr.dismissalListsFindings",
        ].includes(id)
      )
        return "Objections and holds";
      return "Before merging";
    case "safety":
      return one.heading === "Tend" ? "Call permissions" : one.heading;
    case "models":
      return id === "programs"
        ? "Programs"
        : id === "models.banned"
          ? "Blocked models"
          : "When work stops";
    case "accounts":
      return "Account limits";
    case "roles":
      return "Roles";
    case "repositories":
      return id === "repository" ? "Repository" : "Worktree cleanup";
    case "automations":
      return id === "automations" ? "Automatic work" : "Backyard";
    default:
      return one.heading === "Tend" ? "Preferences" : one.heading;
  }
};

function TopicValue({
  one,
  at,
  state,
  children,
}: {
  readonly one: ListedSetting;
  readonly at: GardenRowAt;
  readonly state: DeclaredState;
  readonly children: ReactNode;
}) {
  if (at.marks !== "garden" || one.setting.control.kind !== "toggle")
    return children;
  const now = shown(one, state.edits.get(one.setting.id), at.here);
  const own = isHere(now.from, at.here);
  const parentValue = one.aboveValue === true ? "On" : "Off";
  const label = titleOf(one);
  const parent = one.above.kind === "chosen" ? at.nameOf(one.above.at) : "Home";
  return (
    <div className={SETTING} data-setting={one.setting.id}>
      <div className={ROW_LINE + " flex-wrap"}>
        <RowLabel
          label={label}
          sub={own ? "Set for " + at.name : "From " + parent}
        />
        <select
          className={FIELD + " max-w-full"}
          aria-label={label}
          value={own ? (now.value === true ? "on" : "off") : "follow"}
          onChange={(e) =>
            void state.write(
              one.setting,
              e.target.value === "follow"
                ? { kind: "default" }
                : {
                    kind: "value",
                    value: e.target.value === "on",
                  },
            )
          }
        >
          <option value="follow" disabled={one.above.kind === "unheard"}>
            Follow {parent} ·{" "}
            {one.above.kind === "unheard" ? "Unavailable" : parentValue}
          </option>
          <option value="on">Always on</option>
          <option value="off">Always off</option>
        </select>
      </div>
      <Note notice={state.notes.get(one.setting.id) ?? null} />
    </div>
  );
}

function Rows({
  name,
  items,
  draw,
}: {
  readonly name: string;
  readonly items: readonly ListedSetting[];
  readonly draw: (one: ListedSetting) => ReactNode;
}) {
  const more = items.filter((one) => titleOf(one) !== one.setting.label);
  return (
    <Group level="h3" name={name} note={null}>
      {items.map((one) => (
        <Fragment key={one.setting.id}>{draw(one)}</Fragment>
      ))}
      {more.length > 0 && (
        <details className="border-t border-line py-3 text-meta text-muted row-inset">
          <summary className="cursor-pointer text-accent-text">
            What these settings do
          </summary>
          <dl className="mb-0 flex flex-col gap-3">
            {more.map((one) => (
              <div key={one.setting.id}>
                <dt className="font-medium text-ink">{titleOf(one)}</dt>
                <dd className="m-0">{one.setting.label}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </Group>
  );
}

function Personal({
  topic,
  opened,
}: {
  readonly topic: Topic;
  readonly opened: Opened;
}) {
  const { port, at } = opened;
  switch (topic.key) {
    case "look":
      return <Look appearance={port.appearance} overlay={port.overlay} />;
    case "accounts":
      return (
        <>
          <SectionGroup name="Sign-ins" finds={[]}>
            <SignIns {...opened} />
          </SectionGroup>
          <SectionGroup name="Secrets" finds={[]}>
            <Secrets secrets={port.sections.secrets} at={at} />
          </SectionGroup>
        </>
      );
    case "phone":
      return <Phones {...opened} />;
    case "updates":
      return port.updates ? (
        <UpdatesOf {...opened} updates={port.updates} />
      ) : null;
    default:
      return null;
  }
}

function GardenLinks({
  at,
  garden,
  open,
  topics,
  state,
}: {
  readonly at: SettingsAt;
  readonly garden: TendyId;
  readonly open: Visit;
  readonly topics: readonly Topic[];
  readonly state: DeclaredState;
}) {
  const home = at.facts.home;
  if (garden === home)
    return (
      <Group level="h3" name="Choose a garden" note={null}>
        {!at.facts.gardens.length && <div className={ROW}>No gardens yet.</div>}
        {at.facts.gardens.map((g) => (
          <button
            type="button"
            className={ROW + " w-full text-left hover:bg-hover"}
            key={g.id}
            onClick={() => open(g.id, "gardens")}
          >
            <Icon name="sprout" size={16} />
            <RowLabel
              label={g.name}
              sub={
                g.machine === SAT_AT_WORDS || g.machine === at.facts.satAt
                  ? null
                  : g.machine
              }
            />
            <Icon name="chevron_r" size={15} />
          </button>
        ))}
      </Group>
    );
  if (state.listing.kind !== "read") return null;
  const here = at.places.rowAtOf(garden);
  const listed = state.listing.listed.filter(
    (one) => one.setting.control.kind !== "secret",
  );
  return (
    <Group
      level="h3"
      name={"Settings for " + here.name}
      note="Choose a topic to see or change these values."
    >
      {topics
        .filter((t) => t.scoped)
        .map((t) => {
          const items = listed.filter((one) => topicOfSetting(one) === t.key);
          if (!items.length) return null;
          const own = items.filter((one) => isHere(one.from, here.here));
          return (
            <button
              key={t.key}
              type="button"
              className={ROW + " w-full text-left hover:bg-hover"}
              onClick={() => open(garden, t.key)}
            >
              <Icon name={t.glyph} size={16} />
              <RowLabel
                label={t.title}
                sub={
                  own.length
                    ? own.map(titleOf).join(" · ")
                    : "Uses inherited settings"
                }
              />
              <Icon name="chevron_r" size={15} />
            </button>
          );
        })}
    </Group>
  );
}

export function TopicBody({
  topic,
  topics,
  garden,
  opened,
  localRows,
  open,
}: {
  readonly topic: Topic;
  readonly topics: readonly Topic[];
  readonly localRows: readonly ListedSetting[];
  readonly garden: TendyId;
  readonly opened: Opened;
  readonly open: Visit;
}) {
  const { at, port } = opened;
  const named = at.places.atOf(garden);
  const scope = at.places.rowAtOf(garden);
  const state = useGardenSettings(
    at.readers,
    named,
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  const items =
    state.listing.kind === "read"
      ? state.listing.listed.filter(
          (one) =>
            one.setting.control.kind !== "secret" &&
            topicOfSetting(one) === topic.key,
        )
      : [];
  const picks = useRouted(state, scope, items.some(routesPicks));
  const key = topic.key;
  const draw = (one: ListedSetting) => {
    const label = titleOf(one);
    const listed =
      label === one.setting.label
        ? one
        : { ...one, setting: { ...one.setting, label } };
    return (
      <TopicValue one={one} at={scope} state={state}>
        <ByKind listed={listed} state={state} at={scope} picks={picks} />
        {one.setting.id === OVERLAY_LISTEN ? (
          <HomeOnHaikuRow haiku={port.sections.homeHaiku} fresh={at.moved} />
        ) : null}
      </TopicValue>
    );
  };
  const groups = new Map<string, ListedSetting[]>();
  for (const item of items) {
    if (
      standsApart(item) ||
      (key === "pullRequests" && reviewRows.includes(item.setting.id))
    )
      continue;
    const heading = groupOf(topic, item);
    const group = groups.get(heading) ?? [];
    group.push(item);
    groups.set(heading, group);
  }
  const rows = (
    <>
      {items.filter(standsApart).map((one) => (
        <Group
          key={one.setting.id}
          level="h3"
          name="Model defaults"
          note={null}
        >
          {draw(one)}
        </Group>
      ))}
      {[...groups].map(([name, list]) => (
        <Rows key={name} name={name} items={list} draw={draw} />
      ))}
    </>
  );
  const machineGroups: Record<string, string> = {
    machines: "Computers",
    mcp: "Servers by machine",
    roles: "Personal code",
    voice: "On each machine",
    safety: "App access",
    resources: "Local resources",
    accounts: "Machine credentials",
  };
  return (
    <div
      className={GROUPS}
      data-garden-settings={named.home ? undefined : garden}
    >
      {!named.home && key !== "gardens" && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-meta">
          <button
            type="button"
            className="text-accent-text"
            onClick={() => open(garden, "gardens")}
          >
            {named.name} · Garden settings
          </button>
          <button
            type="button"
            className="text-accent-text"
            onClick={() => open(at.facts.home, key)}
          >
            {key === "pullRequests" ? "All repositories" : "See Home defaults"}
          </button>
        </div>
      )}
      {!named.home && state.listing.kind === "reading" && (
        <p role="status">Reading settings for {named.name}…</p>
      )}
      {!named.home && state.listing.kind === "refused" && (
        <Refused why={state.listing.why} />
      )}
      {!named.home && <ReadAgainRefused name={named.name} why={state.again} />}
      {key === "gardens" && (
        <GardenLinks
          at={at}
          state={state}
          topics={topics}
          open={open}
          garden={garden}
        />
      )}
      {key === "pullRequests" && (
        <ReviewSettings
          compare={port.sections.compare}
          at={at}
          garden={garden}
          state={state}
          open={open}
        />
      )}
      {named.home && key === "accounts" && (
        <Personal opened={opened} topic={topic} />
      )}
      {key === "safety" && named.home ? (
        <SafetyAround {...opened} rows={rows} />
      ) : (
        rows
      )}
      {key === "models" && (
        <button
          className="inline-flex items-center gap-1 self-start text-ui text-accent-text"
          type="button"
          onClick={() => open(at.facts.home, "accounts")}
        >
          Manage accounts and sign-ins <Icon name="chevron_r" size={15} />
        </button>
      )}
      {named.home && key !== "accounts" && (
        <Personal opened={opened} topic={topic} />
      )}
      {named.home &&
        machineGroups[key] &&
        (key === "machines" ||
          key === "roles" ||
          at.facts.machines.some((m) => m.value !== opened.here) ||
          localRows.some((one) => onTopic(one, key))) && (
          <SectionGroup name={machineGroups[key]} finds={[]}>
            <MachineLinks port={port} topic={key} />
          </SectionGroup>
        )}
      {topic.scoped &&
        state.listing.kind === "read" &&
        !items.length &&
        key !== "safety" &&
        key !== "resources" && (
          <p role="status" className="m-0 text-meta text-muted">
            {topic.title} has no settings yet.
          </p>
        )}
    </div>
  );
}
