import { FolderField } from "../../../../../../packages/kit/src/parts/folderfield/folderfield"
import { Icon } from "../../../kit/icons"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"
import { FieldRow } from "../fields"

function Foldered({ name, path, press }: Pick<PropsOf<typeof FolderField>, "name" | "path"> & { readonly press: Pressing<typeof FolderField.props> }) {
  return (
    <FieldRow name={name}>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
        <Icon name="folder" size={14} />
        {path === "" ? <span className="text-ui">No folder chosen</span> : <code className="min-w-0 break-all font-mono text-meta">{path}</code>}
      </span>
      <PressButton look="plain" glyph="folder" aria-label={`Choose a folder for ${name}`} tells={press("does")} />
    </FieldRow>
  )
}

export const DrawnFolderField = drawn(FolderField, ({ props, press }) => <Foldered name={props.name} path={props.path} press={press} />)
