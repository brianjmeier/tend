import {
  andJoined,
  isToolkitCard,
  type ListedRow,
  type ResourceKind,
  type PageBody,
  type PageFile,
  type RegionId,
  type TendyId,
  type View,
} from "../../../protocol/src/index";
import { hereMachineOf, machineWordsAt } from "../../../view/src/machines";
import { fillBoard, linkedContent } from "../../../view/src/fill";
import {
  faceOf,
  isTroubleView,
  type BoardRegion,
  type Data,
  type ResourcesView,
  type SourceView,
} from "../../../view/src/index";
import { descriptionBlocks, graph, group, text, type Block } from "./content";

const drawing = (view: View, now: number): Block[] => {
  const children = (items: readonly View[]) =>
    items.flatMap((item) => drawing(item, now));
  switch (view.kind) {
    case "stack":
    case "list":
      return children(view.items);
    case "card":
    case "row":
      return [group([], "", children(view.items), view.kind === "row")];
    case "heading":
      return [{ kind: "title", text: view.text }];
    case "prose":
      return [{ kind: "markdown", text: view.markdown }];
    case "word":
      return [text(view.words)];
    case "note":
      return [text(`${view.by} · ${view.at}\n${view.text}`)];
    case "chip":
      return [text(faceOf(view.state, false).word)];
    case "progress":
      return [text(`${view.value} / ${view.max}`)];
    case "timeLeft":
      return [
        text(
          `${Math.max(0, Math.ceil((Date.parse(view.startedAt) + view.ms - now) / 1000))}s`,
        ),
      ];
    case "press":
    case "opens":
      return [{ kind: "badge", text: view.label }];
    case "grid":
      return view.rows.map((row) =>
        group(
          [],
          row.header,
          [
            ...children(row.beside),
            ...row.cells.map((cell, index) =>
              group([], view.columns[index]!.label, drawing(cell, now), false),
            ),
          ],
          false,
        ),
      );
    default:
      return [];
  }
};

type Row = Pick<
  ListedRow,
  "title" | "end" | "word" | "address" | "tags" | "progress"
>;

const rowBlock = (row: Row): Block =>
  text(
    [
      row.title,
      row.end,
      row.word,
      row.address,
      ...row.tags.map((tag) => tag.word),
      row.progress?.words,
    ]
      .filter(Boolean)
      .join(" · "),
  );

export type PageIn = (
  tendy: TendyId,
  region: RegionId,
) => Exclude<PageBody, PageFile> | null;

const showsResources = ({ view }: BoardRegion): boolean =>
  view?.shape === "resources" ||
  (view?.shape === "component" && view.view.regions.some(showsResources));

export const boardShowsResources = (
  data: Data,
  by: TendyId,
  now: number,
): boolean => {
  const owner = data.tendies.find((one) => one.id === by);
  return (
    owner !== undefined &&
    fillBoard(
      { kind: "tendy", tendy: by },
      owner.board,
      data,
      now,
    ).regions.some(showsResources)
  );
};

export const snapshot = (
  data: Data,
  by: TendyId,
  pageIn: PageIn,
  now: number,
  heldHere: readonly ResourceKind[],
): readonly Block[] => {
  const owner = data.tendies.find((one) => one.id === by);
  if (!owner) return [];
  const nameOf = (id: string) =>
    data.tendies.find((one) => one.id === id)?.name ?? id;
  const description = data.descriptions.find((one) => one.tendy === by);
  const board = fillBoard({ kind: "tendy", tendy: by }, owner.board, data, now);
  const resourceBlocks = (view: ResourcesView): readonly Block[] => {
    const named = machineWordsAt(hereMachineOf(data));
    const left = data.machines
      .filter(
        ({ kind, machine }) =>
          kind !== "here" && (view.everyMachine || view.machines.has(machine)),
      )
      .map(({ machine }) => named(machine));
    return [
      ...heldHere.flatMap(({ name, leases }) => {
        if (leases.kind === "failed")
          return [text(`${name} could not be read: ${leases.why}`)];
        return leases.rows.length === 0
          ? []
          : [group([], name, leases.rows.map(rowBlock), false)];
      }),
      ...(left.length === 0
        ? []
        : [text(`Not listed here: what ${andJoined(left)} holds.`)]),
    ];
  };
  const source = (shown: SourceView): readonly Block[] => {
    switch (shown.shape) {
      case "reference": {
        const { garden, name, shown: child, note } = shown.view;
        const linked = linkedContent(child.view);
        const label = text(`From ${name}`);
        if (note !== undefined)
          return [
            label,
            ...(note.kind === "drawn"
              ? descriptionBlocks(note.text, nameOf)
              : [text(note.why)]),
          ];
        if (linked.kind === "drawing") {
          const drawn = data.drawn.find(
            (one) =>
              one.by === garden &&
              one.region === child.region.id &&
              !isToolkitCard(one.region, one.made),
          );
          return drawn ? [label, ...drawing(drawn.view, now)] : [label];
        }
        return linked.kind === "inline" && child.view !== null
          ? [label, ...source(child.view)]
          : [label];
      }
      case "component":
        return shown.view.regions.flatMap(regionBlocks);
      case "list":
        return shown.view.items.map((row) =>
          rowBlock({
            ...row,
            title: [row.title, row.group].filter(Boolean).join(" · "),
            address: null,
          }),
        );
      case "graph": {
        const { name, drawn, none } = shown.view;
        return [drawn === null ? text(none) : graph(name, drawn, nameOf)];
      }
      case "asks":
        return shown.view.calls.map((call) => {
          if (!isTroubleView(call))
            return group(
              [call.ask],
              call.title,
              [
                text(call.line),
                ...call.questions.map((question) =>
                  group(
                    [],
                    question.words,
                    question.options.map((option) => text(option.label)),
                    false,
                  ),
                ),
              ],
              false,
            );
          const { shown: trouble } = call.wants;
          return text(
            trouble.kind === "state"
              ? `${trouble.who} · ${trouble.words}`
              : `${trouble.line.what} · ${trouble.line.refused}`,
          );
        });
      case "running":
        return shown.view.items.map((item) =>
          text(`${item.name} · ${item.line}`),
        );
      case "tendies":
        return shown.view.tendies.map((row) =>
          text([row.name, row.role, row.line].filter(Boolean).join(" · ")),
        );
      case "tendy":
        return [text([shown.view.name, ...shown.view.facts].join(" · "))];
      case "holds":
        return shown.view.tendies.map((one) =>
          text(
            [
              one.name,
              one.role,
              one.held.kind === "only"
                ? one.held.words
                : one.held.toolkits.map((kit) => kit.name).join(", "),
            ].join(" · "),
          ),
        );
      case "conversation":
      case "drawing":
      case "canvas":
        return [];
      case "resources":
        return resourceBlocks(shown.view);
    }
  };
  const regionBlocks = ({ region, view }: BoardRegion): Block[] => {
    if (view === null) return [];
    const content = source(view);
    return content.length === 0
      ? []
      : [group([region.id], region.title ?? "", content, false)];
  };
  const draws = data.drawn.flatMap((one): Block[] => {
    if (one.by !== by) return [];
    const held = board.regions.find(({ region }) => region.id === one.region);
    if (!held && !isToolkitCard(one.region, one.made)) return [];
    const names: string[] = [one.region];
    const title = held?.region.title ?? "";
    if (one.view.kind !== "page")
      return [group(names, title, drawing(one.view, now), false)];
    const body = pageIn(by, one.region);
    if (!body) return [];
    names.push(one.view.page);
    const page: Block =
      body.kind === "markdown"
        ? { kind: "markdown", text: body.markdown }
        : { kind: "html", text: body.html };
    return [group(names, title, [page], false)];
  });
  return [
    ...(description ? descriptionBlocks(description.text, nameOf) : []),
    ...draws,
    ...board.regions.flatMap(regionBlocks),
  ];
};
