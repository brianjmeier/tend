import { list, nullable, struct, text, union, words } from "./decode";
import { TendyId } from "./ids";

export type FoldersOn =
  | { readonly kind: "machine"; readonly machine: string }
  | { readonly kind: "garden"; readonly garden: TendyId };

export type FoldersAsked = {
  readonly on: FoldersOn;
  readonly at: string | null;
};

export type FolderListing = {
  readonly at: string;
  readonly folders: readonly string[];
  readonly known: readonly string[];
};

export type FolderLookAsked = { readonly on: FoldersOn; readonly at: string };

export type FolderLooked = {
  readonly at: string;
  readonly kind: "repository" | "plain";
};

export const foldersOn = union<FoldersOn>({
  machine: { machine: text },
  garden: { garden: TendyId },
});

export const foldersAsked = struct<FoldersAsked>({
  on: foldersOn,
  at: nullable(text),
});

export const folderListing = struct<FolderListing>({
  at: text,
  folders: list(text),
  known: list(text),
});

export const folderLookAsked = struct<FolderLookAsked>({
  on: foldersOn,
  at: text,
});

export const folderLooked = struct<FolderLooked>({
  at: text,
  kind: words(["repository", "plain"]),
});

const stepped = (parts: readonly string[], part: string): readonly string[] => {
  if (part === "" || part === ".") return parts;
  return part === ".." ? parts.slice(0, -1) : [...parts, part];
};

export const folderPathOf = (path: string): string | null =>
  path.startsWith("/")
    ? `/${path.split("/").reduce(stepped, []).join("/")}`
    : null;

export const parentFolderOf = (path: string): string | null => {
  if (path === "/") return null;
  const cut = path.lastIndexOf("/");
  return cut <= 0 ? "/" : path.slice(0, cut);
};
