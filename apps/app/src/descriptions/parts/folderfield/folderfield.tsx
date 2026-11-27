import { FolderField } from "../../../../../../packages/kit/src/parts/folderfield/folderfield"
import { Icon } from "../../../kit/icons"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { FieldRow } from "../fields"

export const DrawnFolderField = drawn(FolderField, ({ props: { name, path }, press }) => {
  const told = press("does")
  return (
    <FieldRow name={name}>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
        <Icon name="folder" size={14} />
        {path === "" ? <span className="text-ui">No folder chosen</span> : <code className="min-w-0 break-all font-mono text-meta">{path}</code>}
      </span>
      <PressButton look="plain" glyph="folder" aria-label={`${told.word} for ${name}`} tells={told} />
    </FieldRow>
  )
})
