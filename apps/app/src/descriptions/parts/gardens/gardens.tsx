import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { Gardens } from "../../../../../../packages/kit/src/parts/gardens/gardens"
import { homeOf, type Palette, type Tendy } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { useGround } from "../../ground"
import { asksUnder, gardenNameOf, pathTo, Reading, stepInto, whoIn, type Live } from "../../live"
import { drawn } from "../drawing"

const NO_HOME = { words: "No garden is here yet.", id: null }

const WAITS = ", waits on you"

const MARK: Readonly<Record<Palette, string>> = {
  "role-1": "text-role-1-mark",
  "role-2": "text-role-2-mark",
  "role-3": "text-role-3-mark",
  "role-4": "text-role-4-mark",
  "role-5": "text-role-5-mark",
  "role-6": "text-role-6-scarf",
  home: "text-home-mark",
}

type Seen = { readonly live: Live; readonly path: ReadonlySet<TendyId>; readonly chrome: boolean }

const marked = (seen: Seen, tendy: Tendy): boolean => tendy.parent !== null && tendy.id !== seen.live.here && tendy.parent !== seen.live.here && !seen.path.has(tendy.id) && asksUnder(seen.live, tendy.id).length > 0

function Row({ seen, tendy, depth }: { readonly seen: Seen; readonly tendy: Tendy; readonly depth: number }) {
  const who = whoIn(seen.live.data, tendy.id)
  const here = tendy.id === seen.live.here
  const waits = marked(seen, tendy)
  const inside = tendy.parent !== null && seen.path.has(tendy.id) ? seen.live.data.tendies.filter((one) => one.parent === tendy.id) : []
  return (
    <li className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-current={here ? "page" : undefined}
        aria-label={waits ? `${gardenNameOf(tendy)}${WAITS}` : undefined}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
        className={cx(
          "flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-row py-1 pr-2 text-left text-ui",
          seen.chrome ? "text-chrome-ink hover:bg-chrome-raised focus-visible:outline-2 focus-visible:outline-chrome-focus" : "text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus",
          here ? (seen.chrome ? "bg-chrome-high font-semibold" : "bg-selected font-semibold") : "",
        )}
        onClick={() => void stepInto(seen.live, tendy)}
      >
        <span className={cx("flex flex-none", who === null ? "" : MARK[who.palette])}>
          <Icon name={tendy.parent === null ? "home" : "leaf"} size={14} />
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{gardenNameOf(tendy)}</span>
        {waits ? <span aria-hidden="true" className="size-2 flex-none rounded-full bg-waits" /> : null}
      </button>
      {inside.length > 0 ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {inside.map((one) => (
            <Row key={one.id} seen={seen} tendy={one} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

function Tree({ name, home, live }: { readonly name: string; readonly home: Tendy; readonly live: Live }) {
  const seen: Seen = { live, path: new Set(pathTo(live.data, live.here).map((one) => one.id)), chrome: useGround() === "chrome" }
  return (
    <ul aria-label={name} className="m-0 flex list-none flex-col gap-px p-0">
      <Row seen={seen} tendy={home} depth={0} />
      {live.data.tendies
        .filter((one) => one.parent === home.id)
        .map((one) => (
          <Row key={one.id} seen={seen} tendy={one} depth={0} />
        ))}
    </ul>
  )
}

export const DrawnGardens = drawn(Gardens, ({ props }) => (
  <Reading find={(live) => homeOf(live.data)} missing={NO_HOME}>
    {(home, live) => <Tree name={props.name} home={home} live={live} />}
  </Reading>
))
