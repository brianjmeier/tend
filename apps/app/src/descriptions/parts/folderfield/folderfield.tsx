import { FolderField } from "../../../../../../packages/kit/src/parts/folderfield/folderfield"
import { Icon } from "../../../kit/icons"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { pressLook } from "../press/press"
import { FieldRow } from "../fields"

function Foldered({ name, path, does, press }: PropsOf<typeof FolderField> & { readonly press: Pressing }) {
  return (
    <FieldRow name={name}>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
        <Icon name="folder" size={14} />
        {path === "" ? <span className="text-ui">No folder chosen</span> : <code className="min-w-0 break-all font-mono text-meta">{path}</code>}
      </span>
      <button type="button" aria-label={`Choose a folder for ${name}`} className={pressLook("plain")} onClick={press(does)}>
        <Icon name="folder" size={14} />
        Choose a folder
      </button>
    </FieldRow>
  )
}

export const DrawnFolderField = drawn(FolderField, ({ props, press }) => <Foldered {...props} press={press} />)
