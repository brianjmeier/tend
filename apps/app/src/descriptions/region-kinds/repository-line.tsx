import { useState, type ReactNode } from "react";

import {
  repositoryName,
  type RepositoryLine as Line,
} from "../../../../../packages/view/src/repository";
import { waitsWords } from "../../../../../packages/view/src/waiting";
import type { Presses, RepositoryAnswer } from "../acts";
import { cx, Icon } from "../../kit/icons";
import { COMPACT_PRESS } from "../../kit/primitives";
import { NOTICE_LOOK, noticeRole, type Notice } from "../../kit/refusal";
import { FolderPicker } from "../../kit/folder-picker";
import type { MenuItem } from "../../kit/menu";

const noticeOf = (answer: RepositoryAnswer): Notice | null => {
  if (answer.kind === "set") return null;
  if (answer.kind === "waits")
    return {
      words: `${waitsWords("The repository", answer.machine)}.`,
      tone: "info",
    };
  if (answer.kind === "queued")
    return { words: `It waits for ${answer.waitsFor}.`, tone: "error" };
  return { words: answer.why, tone: "error" };
};

const NONE = "No repository";

const saidOf = (line: Line, name: string): string => {
  if (line.value === "") return `${NONE}. Choose one.`;
  const at = name === line.value ? "" : ` at ${line.value}`;
  const from = line.from === null ? "" : `, ${line.from}`;
  return `Repository: ${name}${at}${from}. Choose another.`;
};

export type RepositoryPress = {
  readonly press: ReactNode;
  readonly item: MenuItem;
  readonly held: ReactNode;
};

export function useRepositoryPress(
  line: Line | null,
  presses: Presses,
): RepositoryPress | null {
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  if (line === null) return null;
  const write = async (value: string | null): Promise<void> => {
    setNotice(null);
    setNotice(
      noticeOf(
        await presses.ask({
          kind: "setRepository",
          garden: line.garden,
          value,
        }),
      ),
    );
  };
  const name = line.value === "" ? NONE : repositoryName(line.value);
  const said = saidOf(line, name);
  const press = (
    <button
      type="button"
      aria-label={said}
      title={said}
      className={COMPACT_PRESS}
      onClick={() => setPicking(true)}
    >
      <Icon name="folder" size={14} />
      <span
        data-repository-name=""
        className="min-w-[6ch] max-w-[24ch] truncate"
      >
        {name}
      </span>
    </button>
  );
  const held = (
    <>
      {notice === null ? null : (
        <p
          role={noticeRole(notice.tone)}
          data-tone={notice.tone}
          className={cx(
            "m-0 basis-full break-words text-meta",
            NOTICE_LOOK[notice.tone],
          )}
        >
          {notice.words}
        </p>
      )}
      {picking ? (
        <FolderPicker
          title={line.title}
          value={line.value}
          takes="repository"
          place={{
            kind: "on",
            where: line.where,
            browse: (at) =>
              presses.ask({ kind: "browseFolders", garden: line.garden, at }),
          }}
          onTake={(path) => {
            setPicking(false);
            const written = path === line.above ? null : path;
            if (written !== line.own) void write(written);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  );
  return {
    press,
    item: {
      kind: "glyph",
      label: said,
      icon: "folder",
      onSelect: () => setPicking(true),
    },
    held,
  };
}
