import {
  MCP_PROXY_RESULT,
  type Answer,
  type Json,
  type PageBody,
  type RegionId,
  type ResourceKind,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { selectBlocks } from "../../../../packages/renderer/src/boards/content";
import {
  MissingPageElement,
  render,
} from "../../../../packages/renderer/src/boards/render";
import {
  boardShowsResources,
  snapshot,
  type PageIn,
} from "../../../../packages/renderer/src/boards/snapshot";
import { done, refused } from "../../../../packages/tend/src/answers";
import type {
  BoardFormat,
  BoardScope,
} from "../../../../packages/tend/src/tend";
import type { Data } from "../../../../packages/view/src/index";
import { thrownWords, type World } from "../../../../packages/world/src/index";

export type KeptPageIn = (tendy: TendyId, region: RegionId) => PageBody | null;

type ReadPage = Exclude<PageBody, { readonly kind: "file" }>;

export type FileHtml = (hash: string) => Promise<string | null>;

const filesRead = async (
  data: Data,
  by: TendyId,
  pageIn: KeptPageIn,
  html: FileHtml,
): Promise<PageIn> => {
  const readOne = async (body: PageBody | null): Promise<ReadPage | null> => {
    if (body?.kind !== "file") return body;
    const text = await html(body.hash);
    return text === null
      ? { kind: "markdown", markdown: `${body.name} is no longer kept` }
      : { kind: "html", html: text };
  };
  const read = new Map<RegionId, ReadPage | null>(
    await Promise.all(
      data.drawn
        .filter((one) => one.by === by && one.view.kind === "page")
        .map(
          async (one) =>
            [one.region, await readOne(pageIn(by, one.region))] as const,
        ),
    ),
  );
  return (_tendy, region) => read.get(region) ?? null;
};

export const exportBoard = async (
  world: World,
  under: string,
  data: Data,
  keptPageIn: KeptPageIn,
  html: FileHtml,
  leases: () => Promise<readonly ResourceKind[]>,
  by: TendyId,
  format: BoardFormat,
  scope: BoardScope,
  signal: AbortSignal,
): Promise<Answer> => {
  const folder = `${under}/${by}/${world.ids.mint()}`;
  try {
    const now = world.clock.now();
    const pageIn = await filesRead(data, by, keptPageIn, html);
    const held = boardShowsResources(data, by, now) ? await leases() : [];
    const selected = selectBlocks(snapshot(data, by, pageIn, now, held), scope);
    if (selected.kind === "refused") return refused("invalid", selected.why);
    const title = data.tendies.find((one) => one.id === by)!.name;
    const exported = await render(
      world,
      title,
      selected.blocks,
      format,
      signal,
    );
    const content: Json[] = [];
    for (const file of exported) {
      signal.throwIfAborted();
      const path = `${folder}/board.${file.format === "html" ? "html" : "mmd"}`;
      await world.files.writePrivate(
        path,
        new TextEncoder().encode(file.source),
      );
      const preview = { shown: file.images.length, total: file.pages };
      content.push({
        type: "text",
        text: JSON.stringify({ format: file.format, path, preview }),
      });
      for (const image of file.images)
        content.push({ type: "image", mimeType: "image/jpeg", data: image });
    }
    signal.throwIfAborted();
    return done(MCP_PROXY_RESULT, { content, isError: false });
  } catch (error) {
    await world.files.remove(folder);
    if (error instanceof MissingPageElement)
      return refused("invalid", error.message);
    return refused(
      "unreachable",
      `Tend could not export your board. ${thrownWords(error)}`,
    );
  }
};
