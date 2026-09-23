/**
 * ⌘J from anywhere in the window (DK-01: "a global compose binding
 * restores the conversation from any layout, with focus in the composer").
 *
 * The desk's own `onKeyDown` answers ⌘J while the focus is inside it. This
 * is the rest of the window: the sidebar, a tab strip, a document holding
 * no focus at all. One press must restore ONE conversation, and one the
 * person can see: the shell keeps every tab of a pane mounted and hides
 * the ones behind the selected tab, so a desk still listening from behind
 * another tab is not on screen and never answers — its conversation would
 * come back, and be remembered as back, where nobody is looking. Of the
 * desks on screen (split tiles) the one that last held the focus answers
 * — the shell's own notion of its focused pane, read the one way a view
 * can — and until any has, the first one mounted. A press that lands inside
 * a desk is that desk's, and is left alone here.
 *
 * Module state, on purpose: the desks of one window share one bundle, and
 * "which of us answers" is a fact about the window, not about a desk.
 */

type Listening = {
  readonly desk: HTMLElement
  readonly compose: () => void
  /** Whether the desk is on screen — what the shell says of its tab, read
   *  at the press rather than at the mount, since tabs change under a
   *  mounted desk. */
  readonly shown: () => boolean
}

const listening: Listening[] = []
let front: HTMLElement | null = null

const isCompose = (event: KeyboardEvent): boolean => (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j"

const onKey = (event: KeyboardEvent): void => {
  if (!isCompose(event) || event.defaultPrevented) return
  const target = event.target
  if (target instanceof Node && listening.some((one) => one.desk.contains(target))) return
  const onScreen = listening.filter((one) => one.shown())
  const answering = onScreen.find((one) => one.desk === front) ?? onScreen[0]
  if (answering === undefined) return
  event.preventDefault()
  answering.compose()
}

/** Listen for the window's ⌘J on this desk's behalf until the returned
 *  function is called. `compose` is what the desk's own binding does;
 *  `shown` says whether the desk is on screen at the press. */
export function listenForCompose(desk: HTMLElement, compose: () => void, shown: () => boolean): () => void {
  const entry: Listening = { desk, compose, shown }
  const onFocusIn = () => {
    front = desk
  }
  desk.addEventListener("focusin", onFocusIn)
  if (listening.length === 0) window.addEventListener("keydown", onKey)
  listening.push(entry)
  return () => {
    desk.removeEventListener("focusin", onFocusIn)
    const index = listening.indexOf(entry)
    if (index !== -1) listening.splice(index, 1)
    if (front === desk) front = null
    if (listening.length === 0) window.removeEventListener("keydown", onKey)
  }
}
