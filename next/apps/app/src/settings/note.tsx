import { Icon } from "../kit/icons"
import type { Notice } from "../kit/refusal"

export function Note({ notice }: { readonly notice: Notice | undefined }) {
  if (notice === undefined) return null
  if (notice.tone === "error")
    return (
      <p role="alert" className="m-0 pb-1 text-meta text-red">
        {notice.words}
      </p>
    )
  return (
    <p role="status" className="m-0 flex items-center gap-[6px] pb-1 text-meta text-muted">
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {notice.words}
    </p>
  )
}
