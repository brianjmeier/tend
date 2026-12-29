import {
  Activity,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  SAT_AT_WORDS,
  topicOfId,
  topicOfJob,
  topicOfSetting,
  type ListedJob,
  type ListedSetting,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import {
  findableSetting,
  findScorer,
} from "../../../../../../packages/view/src/settings-find";
import { hereMachineOf } from "../../../../../../packages/view/src/machines";
import {
  HOME_NAME,
  type Data,
} from "../../../../../../packages/view/src/index";
import { Icon, cx } from "../../../kit/icons";
import { navRowClass } from "../../../kit/primitives";
import { SearchBox } from "../../../kit/search-box";
import { useTimers } from "../../../kit/timers";
import { isHere } from "../../../settings/edits";
import { FIELD, ROW } from "../../../settings/row";
import { RowLabel } from "../../../settings/row-label";
import { Group, GROUPS } from "../../../settings/group";
import { titleOf } from "../../../settings/setting-names";
import { WATCH_HERE, topicsFor, type Topic } from "../../../settings/topics";
import { useScroll } from "../../../transcript/scroll";
import { keptAt, shownRow, type Kept } from "../../../settings/row-position";
import {
  helpersOf,
  waitersIn,
  LiveData,
  useLive,
  GARDEN_IN_VIEW,
} from "../../live";
import {
  keepersOf,
  SETTINGS_GARDEN,
  THIS_PHONE,
  type OpensAt,
} from "../../settings-port";
import { ReadAgainRefused } from "../gardensettings/gardensettings";
import { useHomeListing } from "../jobsection/jobsection";
import { HomeHeard, HomeShownBy, type OpenPort } from "../settings/opened";
import { useKeptHere } from "../settings/machines";
import { Refused, type SettingsAt } from "../settingrow/settingrow";
import { repositoryName } from "./review-settings";
import { TopicBody, type Visit } from "./topic-body";

const aliases: Readonly<Record<string, string[]>> = {
  models: [
    "models and accounts",
    "model defaults",
    "backup",
    "effort",
    "try next",
    "fallbacks",
    "programs",
  ],
  accounts: [
    "program sign-ins",
    "sign in",
    "credentials",
    "passwords",
    "API keys",
    "daily resets",
    "account limits",
  ],
  look: [
    "look and keys",
    "theme",
    "dark mode",
    "light mode",
    "notifications",
    "keyboard shortcuts",
    "the kit",
    "take the tour",
  ],
  safety: ["gate", "app access", "reviewer", "permissions"],
  phone: ["phones", "pairing", "relay address", "machines and phone"],
  updates: ["setup", "build", "upgrade"],
  machines: ["linked machines", "health", "restart", "SSH", "move Home"],
  mcp: ["MCP servers", "proxy", "authentication"],
  pullRequests: [
    "auto review",
    "automatic reviews",
    "live progress on GitHub",
    "watch repository",
    "guardians",
  ],
  gardens: ["gardens and roles", "overrides", "inheritance"],
  roles: ["role toolkits", "personal code", "plugins", "starting board"],
  voice: ["microphone", "overlay", "wake words", "screen capture"],
};

type Result = {
  readonly key: string;
  readonly name: string;
  readonly topic: Topic;
  readonly garden: TendyId;
  readonly row?: string;
};
function resultsFor(
  find: string,
  topics: readonly Topic[],
  listed: readonly ListedSetting[],
  at: SettingsAt,
  repositories: Data["repositories"],
): Result[] {
  const scored = findScorer(find);
  const results: Result[] = [];
  const seen = new Set<string>();
  const home = at.facts.home;
  const gardens = topics.find((t) => t.key === "gardens")!;
  for (const one of listed) {
    if (
      seen.has(one.setting.id) ||
      (scored(findableSetting(one, "topic")) === null &&
        scored({ ...findableSetting(one, "topic"), label: titleOf(one) }) ===
          null)
    )
      continue;
    const topic = topics.find((t) => t.key === topicOfSetting(one));
    if (!topic) continue;
    seen.add(one.setting.id);
    results.push({
      key: "row/" + one.setting.id,
      name: titleOf(one),
      topic,
      garden: home,
      row: one.setting.id,
    });
  }
  for (const topic of topics) {
    if (
      scored({
        id: topic.key,
        label: topic.title,
        section: topic.group,
        words: aliases[topic.key] ?? [],
      }) !== null
    )
      results.push({
        key: "topic/" + topic.key,
        name: topic.title,
        topic,
        garden: home,
      });
  }
  const reviews = topics.find((t) => t.key === "pullRequests")!;
  const storage = topics.find((t) => t.key === "repositories")!;
  const repositoryTopic = listed.some((one) => one.setting.id === WATCH_HERE)
    ? reviews
    : storage;
  const repositoryByGarden = new Map(
    repositories.map((row) => [row.garden, row]),
  );
  const offered = new Set(at.facts.gardens.map((g) => g.id));
  for (const garden of at.facts.known) {
    const visible = offered.has(garden.id);
    const row = repositoryByGarden.get(garden.id);
    if (
      row?.repository &&
      (visible || isHere(row.from, { kind: "chosen", at: garden.id }))
    ) {
      const address = row.repository;
      const name =
        repositoryName(address) ??
        (address.startsWith("/")
          ? address.split("/").filter(Boolean).at(-1)
          : null);
      if (
        name &&
        scored({ id: name, label: name, section: "", words: [] }) !== null
      ) {
        results.push({
          key: "repo/" + garden.id,
          name: name + " · " + garden.name,
          topic: repositoryTopic,
          garden: garden.id,
        });
      }
    }
    if (
      visible &&
      scored({
        id: garden.name,
        label: garden.name,
        section: "Garden settings",
        words: [garden.machine],
      }) !== null
    )
      results.push({
        key: "garden/" + garden.id,
        name: garden.name,
        topic: gardens,
        garden: garden.id,
      });
  }
  return results;
}

const initial = (
  start: OpensAt,
  land: string | null,
  listed: readonly ListedSetting[],
) => {
  if (land) {
    const row = listed.find((one) => one.setting.id === land);
    return row ? topicOfSetting(row) : topicOfId(land, null);
  }
  if (start.kind === "garden") return "gardens";
  if (start.kind === "section") {
    if (start.topic) return start.topic;
    if (start.section === SETTINGS_GARDEN) return "overview";
    if (start.section !== THIS_PHONE) return topicOfJob(start.section);
  }
  return "models";
};

const rowsIn = (listing: ReturnType<typeof useHomeListing>["listing"]) =>
  listing.kind === "read" ? listing.listed : [];
const shell = "flex min-h-0 min-w-0 flex-col";

type Place = {
  readonly key: string;
  readonly garden: TendyId;
  readonly id: string;
};

export function TopicPage({
  at,
  port,
  known,
  onYou,
  frame,
}: {
  readonly at: SettingsAt;
  readonly port: OpenPort;
  readonly known: readonly ListedJob[];
  readonly onYou: ReactNode;
  readonly frame: (keeper: TendyId | null, body: ReactNode) => ReactNode;
}) {
  const live = useLive();
  const { listing, again } = useHomeListing(at);
  const local = useKeptHere(port.sections);
  const home = at.facts.home;
  const keepers = keepersOf(live.data, false);
  const topics = topicsFor(known);
  const localRows = rowsIn(local.listing);
  const list = [...rowsIn(listing), ...localRows];
  const [query, setQuery] = useState("");
  const find = query.trim();
  const search = find !== "";
  const results = search
    ? resultsFor(find, topics, list, at, live.data.repositories)
    : [];
  const page = useRef<HTMLElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const [target, aim] = useState<string | null>(null);
  const [asked, receive] = useState(port.asked);
  const [choice, pick] = useState<Place | null>(null);
  const first = port.opensAt;
  const requested =
    choice?.key ??
    (first.kind === "top" && keepers.shared && !port.lands
      ? "overview"
      : port.lands && localRows.some((r) => r.setting.id === port.lands)
        ? topicOfId(port.lands, null)
        : initial(first, port.lands, list));
  const overview = requested === "overview" && keepers.shared !== null;
  const topic = topics.find((t) => t.key === requested) ?? topics[0]!;
  const owner =
    choice?.garden ??
    (first.kind === "garden" || first.kind === "section"
      ? first.garden
      : undefined) ??
    home;
  const garden =
    (topic.scoped || topic.key === "gardens") &&
    at.facts.known.some((g) => g.id === owner)
      ? owner
      : home;
  const active: Place = {
    key: topic.key,
    garden,
    id: topic.key + "/" + garden,
  };
  const [kept, keep] = useState<readonly Place[]>([]);
  const stored = kept.filter(
    (p) => p.garden === home || at.facts.known.some((g) => g.id === p.garden),
  );
  // Only visited editors get a place. Secret and sign-in fields never linger behind another topic.
  const hold = ![
    "accounts",
    "mcp",
    "updates",
    "machines",
    "phone",
    "gardens",
  ].includes(topic.key);
  if (asked !== port.asked) {
    receive(port.asked);
    setQuery("");
    pick(null);
    aim(null);
  }
  if (!overview && !search && hold && !stored.some((p) => p.id === active.id))
    keep([...stored, active]);
  const visible =
    overview || search ? stored : hold ? stored : [...stored, active];
  const lastGarden = useRef(garden);
  if (garden !== home) lastGarden.current = garden;
  const current = overview ? SETTINGS_GARDEN : topic.job;
  const keeper = search ? keepers.shared : keepers.at(current);
  const waiters = new Set(waitersIn(live));
  const waiting = (id: TendyId) =>
    waiters.has(id) ||
    helpersOf(live.data, id).some((item) => waiters.has(item));
  const scroll = useScroll();
  const clocks = useTimers();
  const positions = useRef(new Map<string, number>());
  const anchors = useRef(new Map<string, Kept | null>());
  const jump = choice ? target : port.lands;
  const arrived = useRef("");
  const visit: Visit = (next, key, row) => {
    if (!search && page.current)
      positions.current.set(
        overview ? "overview" : active.id,
        page.current.scrollTop,
      );
    const to = topics.find((t) => t.key === key);
    const where = to?.scoped || key === "gardens" ? next : home;
    const place = { key, garden: where, id: key + "/" + where };
    pick(place);
    setQuery("");
    arrived.current = "";
    aim(row ?? null);
    port.onShown(
      key === "gardens" && where !== home
        ? { kind: "garden", garden: where }
        : {
            kind: "section",
            section:
              key === "overview" ? SETTINGS_GARDEN : (to?.job ?? current),
            topic: key,
            garden: where,
          },
    );
  };
  const choose = (r: Result) => visit(r.garden, r.topic.key, r.row);
  const input = () => field.current?.querySelector("input");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "f" &&
        page.current?.getClientRects().length
      ) {
        e.preventDefault();
        input()?.focus();
        input()?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const shown = search ? "results" : overview ? "overview" : active.id;
  useLayoutEffect(() => {
    const pane = page.current;
    if (!pane) return;
    pane.scrollTop = positions.current.get(shown) ?? 0;
  }, [shown, port.asked]);
  useLayoutEffect(() => {
    const pane = page.current;
    const content = pane?.querySelector<HTMLElement>("[data-settings-top]");
    if (!pane || !content) return;
    const hold = () => {
      const was = anchors.current.get(shown);
      if (was && shownRow(scroll, was.row))
        scroll.move(pane, scroll.box(was.row, pane).y - was.offset);
    };
    hold();
    return scroll.resized(content, hold);
  }, [shown, port.asked, scroll]);
  useLayoutEffect(() => {
    const pane = page.current;
    if (!pane || !jump || search || overview) return;
    const signature = active.id + "/" + jump + "/" + port.asked;
    if (arrived.current === signature) return;
    let timer: unknown;
    let mounted: HTMLElement | null = null;
    const see = () => {
      const found = pane.querySelector<HTMLElement>(
        '[data-topic-current] [data-setting="' + CSS.escape(jump) + '"]',
      );
      if (!found) return false;
      const more = found.closest("details");
      if (more) more.open = true;
      mounted = found;
      arrived.current = signature;
      found.setAttribute("data-landed", "");
      scroll.reveal(found, "glide");
      timer = clocks.setTimeout(
        () => found.removeAttribute("data-landed"),
        1600,
      );
      return true;
    };
    const later = new MutationObserver(() => {
      if (see()) later.disconnect();
    });
    if (!see()) later.observe(pane, { childList: true, subtree: true });
    return () => {
      later.disconnect();
      if (timer !== undefined) clocks.clearTimeout(timer);
      mounted?.removeAttribute("data-landed");
    };
  }, [jump, port.asked, active.id, search, overview, scroll, clocks]);
  const groups = [...new Set(topics.map((t) => t.group))];
  const selected = search ? null : overview ? "overview" : topic.key;
  const marked = (t: Topic) => {
    const id = keepers.marked(t.job);
    return id !== null && topicOfJob(t.job) === t.key && waiting(id);
  };
  const nav = (
    key: string,
    name: string,
    icon: Topic["glyph"],
    wait: boolean,
  ) => (
    <button
      key={key}
      type="button"
      className={cx(
        navRowClass("page"),
        "min-h-9 gap-2.5 px-3 text-left",
        key === selected ? "bg-selected text-accent-text" : "hover:bg-hover",
      )}
      aria-current={key === selected ? "page" : undefined}
      aria-description={wait ? "waits on you" : undefined}
      onClick={() => visit(key === "gardens" ? lastGarden.current : home, key)}
    >
      <Icon name={icon} size={16} />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
      {wait ? <span className="size-2 rounded-full bg-accent" /> : null}
    </button>
  );
  const scope = topic.scoped || topic.key === "gardens";
  // The garden open now stays named, though no list offers it.
  const choices = at.facts.known.filter(
    (g) => g.id === garden || at.facts.gardens.includes(g),
  );
  const selector =
    scope && choices.length > 0 ? (
      <select
        aria-label="Garden"
        className={
          FIELD + " max-w-full truncate @min-[740px]/settings:max-w-60"
        }
        value={garden}
        onChange={(e) =>
          visit(
            choices.find((g) => g.id === e.target.value)?.id ?? home,
            topic.key,
          )
        }
      >
        <option value={home}>
          {topic.key === "gardens"
            ? "All gardens"
            : topic.key === "pullRequests"
              ? "All repositories"
              : topic.key === "safety"
                ? "Machine defaults"
                : "Home defaults"}
        </option>
        {choices.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
            {g.machine === SAT_AT_WORDS || g.machine === at.facts.satAt
              ? ""
              : " · " + g.machine}
          </option>
        ))}
      </select>
    ) : null;
  const opened = { at, port, here: hereMachineOf(live.data) };
  const pending =
    keeper !== null && waiting(keeper) ? (
      <LiveData
        key={keeper}
        live={{ ...live, here: keeper, inView: GARDEN_IN_VIEW }}
      >
        {onYou}
      </LiveData>
    ) : null;
  const header = (title: string, description: string, control: ReactNode) => (
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-[1_1_15rem]">
        <h2 className="m-0 break-words text-page-heading font-semibold text-ink">
          {title}
        </h2>
        <p className="mb-0 mt-1 text-ui text-muted">{description}</p>
      </div>
      {control}
    </header>
  );
  return frame(
    keeper,
    <div
      data-settings=""
      data-by-topic=""
      className="flex min-h-0 min-w-0 flex-1 flex-col @container/settings finds-settings"
    >
      <div className="mx-auto grid min-h-0 w-full max-w-[1210px] flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-x-9 px-4 @min-[740px]/settings:grid-cols-[15.5rem_minmax(0,1fr)] @min-[740px]/settings:grid-rows-[minmax(0,1fr)] @min-[740px]/settings:px-6">
        <aside
          className={shell + " gap-3 pb-3 pt-4 @min-[740px]/settings:py-6"}
        >
          {/* A tab names the page already, so a narrow page repeats the name only where no tab strip stands. */}
          <header className="@max-[740px]/settings:in-[[data-pane]:has([data-pane-strip])]:hidden">
            <h1 className="m-0 px-2 text-page-heading font-semibold text-ink">
              Settings
            </h1>
          </header>
          <div ref={field} className="flex min-w-0 flex-wrap gap-2">
            <SearchBox
              label="Search settings"
              placeholder="Search settings"
              width="min-h-10 min-w-0 flex-1 bg-card touch:[&_input]:text-touch"
              value={query}
              onChange={(value) => {
                if (!search && page.current)
                  positions.current.set(shown, page.current.scrollTop);
                setQuery(value);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery("");
                }
                if (e.key === "Enter" && results[0]) {
                  e.preventDefault();
                  choose(results[0]);
                }
              }}
            />
            <select
              className={
                FIELD + " max-w-[48%] truncate @min-[740px]/settings:hidden"
              }
              aria-label="Settings topic"
              value={overview ? "overview" : topic.key}
              onChange={(e) => visit(home, e.target.value)}
            >
              {keepers.shared && <option value="overview">Overview</option>}
              {groups.map((group) => (
                <optgroup key={group} label={group}>
                  {topics
                    .filter((t) => t.group === group)
                    .map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.title}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>
          <nav
            className="hidden min-h-0 flex-1 overflow-y-auto pb-4 pr-1 [scrollbar-width:thin] @min-[740px]/settings:block"
            aria-label="Settings sections"
          >
            {keepers.shared &&
              nav("overview", "Overview", "settings", waiting(keepers.shared))}
            {groups.map((group) => (
              <div key={group} className="mb-3 mt-1 flex flex-col gap-0.5">
                <div className="px-3 py-1.5 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted">
                  {group}
                </div>
                {topics
                  .filter((t) => t.group === group)
                  .map((t) => nav(t.key, t.title, t.glyph, marked(t)))}
              </div>
            ))}
          </nav>
        </aside>
        <article
          ref={page}
          onScroll={(event) => {
            if (event.target === event.currentTarget)
              anchors.current.set(shown, keptAt(scroll, event.currentTarget));
          }}
          data-settings-measure=""
          aria-label="Settings content"
          className="relative min-h-0 min-w-0 border-b-[length:var(--tendy-strip,0px)] border-transparent keyboard:border-b-0 overflow-y-auto scroll-pt-4 pb-6 [overflow-anchor:none] @min-[740px]/settings:pt-7 @min-[740px]/settings:pr-2"
        >
          <div
            data-settings-top=""
            className="mx-auto flex min-w-0 max-w-[850px] flex-col gap-5"
          >
            <HomeHeard />
            {listing.kind === "reading" && (
              <header>
                <p role="status" className="m-0 text-meta text-muted">
                  Reading Home's settings.
                </p>
              </header>
            )}
            {listing.kind === "refused" && <Refused why={listing.why} />}
            <ReadAgainRefused name={HOME_NAME} why={again} />
            {search ? (
              <div className={GROUPS}>
                <h2 className="m-0 text-page-heading font-semibold text-ink">
                  Search results
                </h2>
                {results.length ? (
                  <Group name="Settings and gardens" level="h3" note={null}>
                    {results.map((r) => (
                      <button
                        type="button"
                        key={r.key}
                        className={ROW + " w-full text-left hover:bg-hover"}
                        onClick={() => choose(r)}
                      >
                        <Icon name={r.topic.glyph} size={16} />
                        <RowLabel
                          label={r.name}
                          sub={
                            r.row || r.key.startsWith("repo/")
                              ? r.topic.title
                              : r.topic.group
                          }
                        />
                        <Icon name="chevron_r" size={15} />
                      </button>
                    ))}
                  </Group>
                ) : listing.kind === "read" &&
                  local.listing.kind !== "reading" ? (
                  <p role="status" data-nothing-found="">
                    No setting matches “{find}”.
                  </p>
                ) : null}
              </div>
            ) : (
              <>
                {overview &&
                  header("Overview", "Choose what you want to change.", null)}
                {overview && pending}
                {overview && (
                  <Group name="Topics" level="h3" note={null}>
                    {topics.map((t) => (
                      <button
                        type="button"
                        key={t.key}
                        className={ROW + " w-full text-left hover:bg-hover"}
                        onClick={() => visit(home, t.key)}
                      >
                        <Icon name={t.glyph} size={16} />
                        <RowLabel label={t.title} sub={t.words} />
                        <Icon name="chevron_r" size={16} />
                      </button>
                    ))}
                  </Group>
                )}
              </>
            )}
            <HomeShownBy.Provider value="by the page">
              {visible.map((p) => {
                const t = topics.find((t) => t.key === p.key);
                const selected = !search && !overview && p.id === active.id;
                if (!t) return null;
                return (
                  <Activity key={p.id} mode={selected ? "visible" : "hidden"}>
                    <section
                      aria-label={t.title}
                      data-settings-section={
                        t.key.startsWith("job/") ? t.job : t.key
                      }
                      data-topic-current={selected ? "" : undefined}
                      className="flex min-w-0 flex-col gap-5"
                    >
                      {header(t.title, t.words, selected ? selector : null)}
                      {selected && pending}
                      <TopicBody
                        topic={t}
                        topics={topics}
                        garden={p.garden}
                        localRows={localRows}
                        opened={opened}
                        open={visit}
                      />
                    </section>
                  </Activity>
                );
              })}
            </HomeShownBy.Provider>
          </div>
        </article>
      </div>
    </div>,
  );
}
