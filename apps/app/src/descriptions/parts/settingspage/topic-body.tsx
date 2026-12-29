import type { ReactNode } from "react";

import {
  SAT_AT_WORDS,
  MODEL_DEFAULTS,
  isRecord,
  SAFETY_REVIEWER,
  topicOfSetting,
  type ListedSetting,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { Icon } from "../../../kit/icons";
import {
  approvalGroup,
  approvalOrder,
} from "../../../settings/landing-approval";
import { HomeOnHaikuRow } from "../../../settings/home-on-haiku";
import { Group, GROUPS } from "../../../settings/group";
import { isHere, shown } from "../../../settings/edits";
import { Note } from "../../../settings/note";
import type { Topic } from "../../../settings/topics";
import { useFieldDescription } from "../../../kit/field-description";
import { FIELD, ROW, ROW_LINE, SETTING } from "../../../settings/row";
import { RowLabel } from "../../../settings/row-label";
import { shortNamed, titleOf } from "../../../settings/setting-names";
import { ExplainedSetting, WhatTheyDo } from "../../../settings/what-they-do";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
} from "../../../settings/readers";
import type { Garden } from "../../../settings/gardens";
import type { GardenRowAt } from "../../../settings/row-at";
import type { DeclaredState } from "../../../settings/use-declared";
import { OVERLAY_LISTEN } from "../../../overlay/watch";
import { Look } from "../looksection/looksection";
import { onTopic } from "../settings/machines";
import { MachineLinks } from "../machinessection/machinessection";
import { Phones } from "../phonesection/phonesection";
import { SafetyAround } from "../safetysection/safety";
import { Secrets } from "../secretssection/secretssection";
import {
  ReadAgainRefused,
  setsAnything,
} from "../gardensettings/gardensettings";
import { ByKind, routesPicks, standsApart } from "../settingrow/by-kind";
import { Refused, useRouted, type SettingsAt } from "../settingrow/settingrow";
import { type Opened } from "../settings/opened";
import { SignIns } from "../signinssection/signinssection";
import { UpdatesOf } from "../updatessection/updatessection";
import { SectionGroup } from "./settings-section";
import { ReviewSettings, reviewRows } from "./review-settings";

export type Visit = (garden: TendyId, topic: string, row?: string) => void;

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
      return approvalGroup(id) ?? "Other merge settings";
    case "safety":
      return one.heading === "Tend" ? "Call permissions" : one.heading;
    case "models":
      return id === "programs"
        ? "Programs"
        : id === "models.banned"
          ? "Blocked models"
          : "When work stops";
    case "roles":
      return one.heading === "Tend" ? "Roles" : one.heading;
    case "repositories":
      return id === "repository" ? "Repository" : "Worktree cleanup";
    case "listeners":
      return id === "listeners" ? "Scheduled checks" : "Backyard";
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
  const description = useFieldDescription();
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
          aria-description={description}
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
  return (
    <Group level="h3" name={name} note={null}>
      {items.map((one) => (
        <ExplainedSetting key={one.setting.id} one={one}>
          {draw(one)}
        </ExplainedSetting>
      ))}
      <WhatTheyDo
        items={items.filter((one) => !approvalGroup(one.setting.id))}
      />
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

function GardenRows({
  at,
  gardens,
  open,
}: {
  readonly at: SettingsAt;
  readonly gardens: readonly Garden[];
  readonly open: Visit;
}) {
  if (gardens.length === 0) return <div className={ROW}>No gardens yet.</div>;
  return gardens.map((g) => (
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
  ));
}

function RowsWithSet({
  at,
  gardens,
  unlisted: [next, ...rest],
  open,
}: {
  readonly at: SettingsAt;
  readonly gardens: readonly Garden[];
  readonly unlisted: readonly Garden[];
  readonly open: Visit;
}) {
  return next === undefined ? (
    <GardenRows at={at} gardens={gardens} open={open} />
  ) : (
    <RowsIfSet
      key={next.id}
      at={at}
      gardens={gardens}
      next={next}
      rest={rest}
      open={open}
    />
  );
}

function RowsIfSet({
  at,
  gardens,
  next,
  rest,
  open,
}: {
  readonly at: SettingsAt;
  readonly gardens: readonly Garden[];
  readonly next: Garden;
  readonly rest: readonly Garden[];
  readonly open: Visit;
}) {
  const settings = useGardenSettings(
    at.readers,
    at.places.atOf(next.id),
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  const set = setsAnything(settings, at.places.rowAtOf(next.id));
  return (
    <RowsWithSet
      at={at}
      gardens={set ? [...gardens, next] : gardens}
      unlisted={rest}
      open={open}
    />
  );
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
        <RowsWithSet
          at={at}
          gardens={at.facts.gardens}
          unlisted={at.facts.known.filter((g) => !at.facts.gardens.includes(g))}
          open={open}
        />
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
  const providers = items.some((item) => item.setting.id === MODEL_DEFAULTS);
  const oldChoices = items.find(
    (one) => one.setting.control.kind === "fallbacks",
  )?.setting.value;
  const hasEarlier =
    Array.isArray(oldChoices) &&
    oldChoices.some(
      (item) =>
        !isRecord(item) ||
        !isRecord(item.applies) ||
        item.applies.kind !== "roles" ||
        !Array.isArray(item.applies.roles) ||
        item.applies.roles.some((role) => role !== SAFETY_REVIEWER),
    );
  const draw = (one: ListedSetting) => (
    <TopicValue one={one} at={scope} state={state}>
      <ByKind listed={shortNamed(one)} state={state} at={scope} picks={picks} />
      {one.setting.id === OVERLAY_LISTEN ? (
        <HomeOnHaikuRow haiku={port.sections.homeHaiku} fresh={at.moved} />
      ) : null}
    </TopicValue>
  );
  const groups = new Map<string, ListedSetting[]>();
  if (key === "pullRequests")
    items.sort(
      (a, b) => approvalOrder(a.setting.id) - approvalOrder(b.setting.id),
    );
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
      {items.filter(standsApart).map((one) =>
        providers && one.setting.control.kind === "fallbacks" ? (
          !hasEarlier ? null : (
            <details key={one.setting.id} className="text-meta text-muted">
              <summary className="cursor-pointer py-2">
                Earlier account restrictions and Safety
              </summary>
              <p>
                Earlier settings still limit the providers available here.
                Removing a restriction can make additional providers eligible.
              </p>
              {draw(one)}
            </details>
          )
        ) : (
          <Group
            key={one.setting.id}
            level="h3"
            name={
              one.setting.control.kind === "fallbacks"
                ? "Model defaults"
                : one.setting.label
            }
            note={null}
          >
            {draw(one)}
          </Group>
        ),
      )}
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
    resources: "On each machine",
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
            {key === "pullRequests"
              ? "All repositories"
              : key === "safety"
                ? "See machine defaults"
                : "See Home defaults"}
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
      {named.home && key === "models" && providers && (
        <SectionGroup name="Providers" finds={[]}>
          <SignIns {...opened} />
        </SectionGroup>
      )}
      {key === "safety" && named.home ? (
        <SafetyAround {...opened} rows={rows} />
      ) : (
        rows
      )}
      {key === "models" && !providers && (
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
        key !== "safety" && (
          <p role="status" className="m-0 text-meta text-muted">
            {topic.title} has no settings yet.
          </p>
        )}
    </div>
  );
}
