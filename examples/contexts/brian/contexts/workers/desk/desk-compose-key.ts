/**
 * ⌘J from anywhere in the window (DK-01: "a global compose binding
 * restores the conversation from any layout, with focus in the composer").
 *
 * The desk's own `onKeyDown` answers ⌘J while the focus is inside it. This
 * is the rest of the window: the sidebar, a tab strip, a document holding
 * no focus at all. One press must restore ONE conversation, so where two
 * desks stand in split tiles the one that last held the focus answers —
 * the shell's own notion of its focused pane, read the one way a view can
 * — and until any has, the first one mounted. A press that lands inside a
 * desk is that desk's, and is left alone here.
 *
 * Module state, on purpose: the desks of one window share one bundle, and
 * "which of us answers" is a fact about the window, not about a desk.
 */

type Listening = {
  readonly desk: HTMLElement
  readonly compose: () => void
}

const listening: Listening[] = []
let front: HTMLElement | null = null

const isCompose = (event: KeyboardEvent): boolean => (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j"

const onKey = (event: KeyboardEvent): void => {
  if (!isCompose(event) || event.defaultPrevented) return
  const target = event.target
  if (target instanceof Node && listening.some((one) => one.desk.contains(target))) return
  const answering = listening.find((one) => one.desk === front) ?? listening[0]
  if (answering === undefined) return
  event.preventDefault()
  answering.compose()
}

/** Listen for the window's ⌘J on this desk's behalf until the returned
 *  function is called. `compose` is what the desk's own binding does. */
export function listenForCompose(desk: HTMLElement, compose: () => void): () => void {
  const entry: Listening = { desk, compose }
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
