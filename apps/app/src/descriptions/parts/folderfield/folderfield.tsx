import { useTriggerAction } from "@openuidev/react-lang"
import type { z } from "zod/v4"

import { FolderField } from "../../../../../../packages/kit/src/parts/folderfield/folderfield"
import { Icon } from "../../../kit/icons"
import { pressClass } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { FieldRow } from "../fields"

function Foldered({ name, path, does }: z.infer<typeof FolderField.props>) {
  const trigger = useTriggerAction()
  return (
    <FieldRow name={name}>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
        <Icon name="folder" size={14} />
        {path === "" ? <span className="text-ui">No folder chosen</span> : <code className="min-w-0 break-all font-mono text-meta">{path}</code>}
      </span>
      <button type="button" aria-label={`Choose a folder for ${name}`} className={pressClass("quiet")} onClick={() => void trigger(name, undefined, does)}>
        <Icon name="folder" size={14} />
        Choose a folder
      </button>
    </FieldRow>
  )
}

export const DrawnFolderField = drawn(FolderField, ({ props }) => <Foldered {...props} />)
