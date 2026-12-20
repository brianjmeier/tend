import { createContext, useContext, type ReactNode } from "react";

import { FolderPick } from "../../../../../../packages/kit/src/parts/folderpick/folderpick";
import {
  NOTHING_CHOSEN,
  type FolderTakes,
} from "../../../../../../packages/view/src/folder-picker";
import { FolderField, type FoldersOn } from "../../../kit/folder-picker";
import { drawn, type Setting } from "../drawing";
import { FieldRow, useField } from "../fields";

const NOT_OFFERED = "Choosing a folder is not offered here.";

const Folders = createContext<FoldersOn | null>(null);

export function FoldersHere({
  folders,
  children,
}: {
  readonly folders: FoldersOn | null;
  readonly children: ReactNode;
}) {
  return <Folders.Provider value={folders}>{children}</Folders.Provider>;
}

function Picked({
  name,
  path,
  takes,
  told,
}: {
  readonly name: string;
  readonly path: string;
  readonly takes: FolderTakes;
  readonly told: Setting;
}) {
  const folders = useContext(Folders);
  const { held, write } = useField(told, path);
  return (
    <FieldRow told={told}>
      {folders === null ? (
        <span className="flex min-w-0 flex-col items-start gap-1">
          <code className="min-w-0 break-all font-mono text-meta text-ink">
            {held === "" ? NOTHING_CHOSEN[takes] : held}
          </code>
          <span className="break-words text-meta text-muted">
            {NOT_OFFERED}
          </span>
        </span>
      ) : (
        <FolderField
          label={name}
          value={held}
          takes={takes}
          place={folders}
          onChoose={write}
        />
      )}
    </FieldRow>
  );
}

export const DrawnFolderPick = drawn(FolderPick, ({ props, set }) => (
  <Picked
    name={props.name}
    path={props.path}
    takes={props.takes}
    told={set("does")}
  />
));
