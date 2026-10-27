import type { AskNotifierPort } from "../../../../packages/renderer/src/platform/ask-notifier"

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export const createTauriAskNotifierPort = (invoke: Invoke): AskNotifierPort => {
  let allowed: Promise<boolean> | null = null
  const permission = async (): Promise<boolean> => {
    const granted = await invoke("plugin:notification|is_permission_granted")
    if (granted !== null) return granted === true
    return (await invoke("plugin:notification|request_permission")) === "granted"
  }
  return {
    notify: async (note) => {
      allowed ??= permission()
      if (!(await allowed)) return
      await invoke("plugin:notification|notify", { options: { title: note.title, body: note.body } })
    },
  }
}
