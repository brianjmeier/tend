import { createContext, useContext } from "react"

export type Clipboard = {
  readonly write: (text: string | Promise<string>) => Promise<void>
}

export const ClipboardContext = createContext<Clipboard | null>(null)

export const useClipboard = (): Clipboard => {
  const clipboard = useContext(ClipboardContext)
  if (clipboard === null) throw new Error("ClipboardContext.Provider is required at the renderer root.")
  return clipboard
}

const plainBlob = (text: string): Blob => new Blob([text], { type: "text/plain" })

export const browserClipboard = (): Clipboard => ({
  write: async (text) => {
    if (typeof text === "string") return navigator.clipboard.writeText(text)
    if (typeof ClipboardItem === "undefined") return navigator.clipboard.writeText(await text)
    return navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then(plainBlob) })])
  },
})
