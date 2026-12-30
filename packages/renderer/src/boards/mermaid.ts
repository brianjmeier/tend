import type { DiagramNode } from "../../../kit/src/parts/diagram/diagram";
import type { EdgeStyle } from "../../../kit/src/parts/diagram/shared";
import type { Block } from "./content";

const arrows: Record<EdgeStyle, string> = {
  solid: "-->",
  both: "<-->",
  dashed: "-.->",
  thick: "==>",
};

const label = (words: string): string =>
  words
    .replace(/[\x00-\x09\x0b-\x1f]/g, " ")
    .replace(/["&<>#%|`\\]/g, (char) => `#${char.charCodeAt(0)};`)
    .replaceAll("\n", "<br/>");

const nodeLines = (
  node: DiagramNode,
  nameOf: (id: string) => string,
): readonly string[] => {
  if (node.kind === "tendy") return [nameOf(node.id), node.line];
  const details =
    node.kind === "node"
      ? node.lines
      : node.fields.map((field) =>
          [
            field.name,
            field.type,
            field.key,
            field.change === "same" ? "" : field.change,
          ]
            .filter(Boolean)
            .join(" "),
        );
  const lines = [node.title, ...details];
  if (node.state !== null) lines.push(node.state.words);
  if (node.change !== "same") lines.push(node.change);
  return lines;
};

export const flowchart = (blocks: readonly Block[]): string => {
  const lines = ["flowchart TD"];
  let next = 0;
  const id = () => `n${++next}`;
  const node = (key: string, words: string) =>
    lines.push(`  ${key}["${label(words)}"]`);
  const section = (key: string, title: string, inside: () => void) => {
    if (title) lines.push(`  subgraph ${key}["${label(title)}"]`);
    inside();
    if (title) lines.push("  end");
  };
  const draw = (block: Block): void => {
    if (block.kind === "group") {
      const [only] = block.children;
      if (
        block.children.length === 1 &&
        only &&
        (only.kind === "group" || only.kind === "chart")
      ) {
        draw({
          ...only,
          title: [block.title, only.title].filter(Boolean).join(" · "),
        });
      } else section(id(), block.title, () => block.children.forEach(draw));
    } else if (block.kind === "chart") {
      const { nodes, edges, groups, pins } = block.model;
      const ids = new Map(nodes.map((one) => [one.id, id()]));
      const groupIds = new Map(groups.map((one) => [one.id, id()]));
      const endpoint = (key: string) => ids.get(key) ?? groupIds.get(key)!;
      const notes = (target: string) =>
        pins
          .filter((pin) => pin.target === target)
          .map((pin) => `${pin.mark} · ${pin.note}`);
      const within = (parent: string | null) => {
        for (const group of groups.filter((one) => one.parent === parent)) {
          const heading = [
            group.title,
            group.change === "same" ? "" : group.change,
            ...notes(group.id),
          ]
            .filter(Boolean)
            .join(" · ");
          section(groupIds.get(group.id)!, heading, () => within(group.id));
        }
        for (const one of nodes.filter((one) => one.group === parent)) {
          node(
            ids.get(one.id)!,
            [...nodeLines(one, block.nameOf), ...notes(one.id)]
              .filter(Boolean)
              .join("\n"),
          );
        }
      };
      section(id(), block.title, () => {
        within(null);
        for (const edge of edges) {
          const caption = [
            edge.label,
            edge.cardinality,
            edge.change === "same" ? "" : edge.change,
            ...notes(`${edge.from}->${edge.to}`),
          ]
            .filter(Boolean)
            .join(" · ");
          const link = caption ? `|"${label(caption)}"|` : "";
          lines.push(
            `  ${endpoint(edge.from)} ${arrows[edge.style]}${link} ${endpoint(edge.to)}`,
          );
        }
      });
    } else if (block.kind === "table") {
      const rows = block.rows.map((row) =>
        row
          .map((cell, index) => `${block.columns[index]} · ${cell}`)
          .join("\n"),
      );
      node(id(), rows.join("\n\n"));
    } else if (block.text.trim()) node(id(), block.text);
  };
  blocks.forEach(draw);
  return lines.join("\n") + "\n";
};
