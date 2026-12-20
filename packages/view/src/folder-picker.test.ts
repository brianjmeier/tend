import { describe, expect, test } from "bun:test";

import {
  folderAimOf,
  folderPickerView,
  type FolderRead,
} from "./folder-picker";

const HOME = "/Users/you";

const read = (
  at: string,
  folders: readonly string[],
  known: readonly string[],
): FolderRead => ({ kind: "read", listing: { at, folders, known } });

const LISTED = read(
  HOME,
  [".config", "Music", "code", "dev", "tend-code"],
  [`${HOME}/tend-code`, "/Volumes/work/shelf"],
);

const shown = (reading: FolderRead, typed: string, repository: boolean) =>
  folderPickerView({
    read: reading,
    typed,
    where: "devbox",
    takes: repository ? "repository" : "folder",
  });

const labels = (view: ReturnType<typeof folderPickerView>) =>
  view.groups.map((group) => [group.label, group.rows.map((row) => row.label)]);

describe("where the folder picker reads", () => {
  test("reads the folder it shows while what is typed filters it; a path typed from the root reads the folder it is in and filters by its last name", () => {
    expect([
      folderAimOf(HOME, ""),
      folderAimOf(HOME, "co"),
      folderAimOf(null, ""),
      folderAimOf(HOME, "/Volumes/wo"),
      folderAimOf(HOME, "/Volumes/work/"),
      folderAimOf(HOME, "/Vol"),
    ]).toEqual([
      { at: HOME, filter: "" },
      { at: HOME, filter: "co" },
      { at: null, filter: "" },
      { at: "/Volumes", filter: "wo" },
      { at: "/Volumes/work", filter: "" },
      { at: "/", filter: "Vol" },
    ]);
  });
});

describe("the folder picker, as it is drawn", () => {
  test("lists on top the folders Tend knows on the machine, then the way up and the folders in the one shown, by name, those starting with a dot left out", () => {
    const view = shown(LISTED, "", false);
    expect(labels(view)).toEqual([
      ["Known on devbox", [`${HOME}/tend-code`, "/Volumes/work/shelf"]],
      [`In ${HOME}`, ["Up to Users", "code", "dev", "Music", "tend-code"]],
    ]);
    expect([view.words, view.take]).toEqual([
      null,
      { path: HOME, label: "Choose you" },
    ]);
    expect(
      view.groups.map((group) => (group.kind === "in" ? group.at : null)),
    ).toEqual([null, HOME]);
    expect(view.groups[1]!.rows.map((row) => row.path)).toEqual([
      "/Users",
      `${HOME}/code`,
      `${HOME}/dev`,
      `${HOME}/Music`,
      `${HOME}/tend-code`,
    ]);
  });

  test("typing filters what is listed, the known folders too; a folder whose name starts with a dot is listed once the typed text starts with one", () => {
    expect([
      labels(shown(LISTED, "co", false)),
      labels(shown(LISTED, ".", false)),
    ]).toEqual([
      [
        ["Known on devbox", [`${HOME}/tend-code`]],
        [`In ${HOME}`, ["code", "tend-code"]],
      ],
      [[`In ${HOME}`, [".config"]]],
    ]);
  });

  test("a typed path is taken whole, listed or not; text that is no path is taken whole only where a repository's address is", () => {
    const volumes = read("/Volumes", ["work"], []);
    expect([
      shown(volumes, "/Volumes/wo", false).take,
      shown(volumes, "/Volumes/work/", false).take,
      shown(LISTED, "git@github.com:you/shelf.git", false).take,
      shown(LISTED, "git@github.com:you/shelf.git", true).take,
    ]).toEqual([
      { path: "/Volumes/wo", label: "Choose wo" },
      { path: "/Volumes/work", label: "Choose work" },
      { path: HOME, label: "Choose you" },
      {
        path: "git@github.com:you/shelf.git",
        label: "Choose git@github.com:you/shelf.git",
      },
    ]);
  });

  test("the folder to choose is named by its own name, since the folder shown is written whole above the list; the root is named /", () => {
    const deep = "/Users/you/code/tend-code/toolkits";
    expect([
      shown(read(deep, [], []), "", false).take,
      shown(read("/", ["Users"], []), "", false).take,
    ]).toEqual([
      { path: deep, label: "Choose toolkits" },
      { path: "/", label: "Choose /" },
    ]);
  });

  test("the field says what can be typed: a filter or a path, and a repository's address where one is taken", () => {
    expect([
      shown(LISTED, "", false).hint,
      shown(LISTED, "", true).hint,
    ]).toEqual([
      "Filter, or type a path from /",
      "Filter, type a path, or paste a git address",
    ]);
  });

  test("the root has no way up", () => {
    expect(labels(shown(read("/", ["Users"], []), "", false))).toEqual([
      ["In /", ["Users"]],
    ]);
  });

  test("every state has words: reading, an empty folder, one holding only folders whose names start with a dot, a filter that matches nothing, and a refusal whole", () => {
    const words = (reading: FolderRead, typed: string) =>
      shown(reading, typed, false).words;
    expect([
      words({ kind: "reading", at: null }, ""),
      words({ kind: "reading", at: "/Volumes" }, ""),
      words(read(`${HOME}/Music`, [], []), ""),
      words(read(`${HOME}/.hidden`, [".git"], []), ""),
      words(LISTED, "zz"),
      words(
        {
          kind: "refused",
          at: `${HOME}/gone`,
          why: `${HOME}/gone is not there`,
        },
        "",
      ),
    ]).toEqual([
      "Reading the home folder on devbox.",
      "Reading /Volumes on devbox.",
      `${HOME}/Music holds no folder.`,
      `${HOME}/.hidden holds only folders whose names start with a dot: type . to list them.`,
      `No folder in ${HOME} matches zz.`,
      `${HOME}/gone is not there`,
    ]);
    expect([
      shown({ kind: "refused", at: `${HOME}/gone`, why: "x" }, "", false).tone,
      shown(LISTED, "zz", false).tone,
    ]).toEqual(["refused", "quiet"]);
  });

  test("refused, the way up from the folder asked is still offered, and nothing is taken but a typed path", () => {
    const refused = shown(
      { kind: "refused", at: `${HOME}/gone`, why: "gone" },
      "",
      false,
    );
    expect([labels(refused), refused.take]).toEqual([
      [[`In ${HOME}/gone`, ["Up to you"]]],
      null,
    ]);
  });
});
