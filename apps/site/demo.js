export function connectDemo(scene, load, tell) {
  const dialog = scene.querySelector("dialog")
  const frame = dialog.querySelector("iframe")
  const trigger = scene.closest("section").querySelector("[data-try]")
  const done = dialog.querySelector("[data-done]")

  function open(action) {
    if (dialog.open) return
    dialog.removeAttribute("inert")
    dialog.showModal()
    load()
    tell({ play: true })
    if (action) tell(action)
  }

  trigger.addEventListener("click", () => open(scene.dataset.scene === "decide" ? { press: "t" } : null))
  done.addEventListener("click", () => dialog.close())
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close()
  })
  dialog.addEventListener("close", () => {
    if (!dialog.open) dialog.setAttribute("inert", "")
  })
  frame.addEventListener("load", () => {
    frame.contentDocument?.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && dialog.open) dialog.close()
    })
  })
  return open
}
