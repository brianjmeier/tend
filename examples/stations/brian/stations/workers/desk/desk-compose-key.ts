
type Listening = {
  readonly desk: HTMLElement
  readonly compose: () => void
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
