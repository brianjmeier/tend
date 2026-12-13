import { qrCodeOf } from "../../../../packages/view/src/qr"

export const TOO_LONG_TO_SCAN = "The link is too long for a code to scan: copy it to the phone instead."

const QUIET_ZONE = 4

export function QrCode({ text, label }: { readonly text: string; readonly label: string }) {
  const qr = qrCodeOf(text)
  if (qr === null) return <p className="m-0 break-words text-meta text-muted">{TOO_LONG_TO_SCAN}</p>
  const side = qr.size + QUIET_ZONE * 2
  const path = qr.dark.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`] : []))).join("")
  return (
    <svg role="img" aria-label={label} data-scan={qr.version} viewBox={`0 0 ${side} ${side}`} shapeRendering="crispEdges" className="block aspect-square w-[200px] max-w-full rounded-card bg-scan-paper">
      <path d={path} className="fill-scan-ink" />
    </svg>
  )
}
