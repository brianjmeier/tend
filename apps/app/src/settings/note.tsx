import { Icon } from "../kit/icons"
import type { Notice } from "../kit/refusal"

export function Note({ notice }: { readonly notice: Notice | null }) {
  if (notice === null) return null
  if (notice.tone === "error")
    return (
      <p role="alert" className="m-0 whitespace-pre-wrap break-words pb-1 text-meta text-red">
        {notice.words}
      </p>
    )
  return (
    <p role="status" className="m-0 flex items-center gap-[6px] break-words pb-1 text-meta text-muted">
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {notice.words}
    </p>
  )
}
