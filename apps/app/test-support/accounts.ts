import { act, fireEvent, waitFor, within } from "@testing-library/react"

import { openMenu } from "./dom"

export const chooseForAccount = async (container: HTMLElement, program: string, more: string, item: string): Promise<void> => {
  const part = await waitFor(() => {
    const found = container.querySelector<HTMLElement>(`[data-account-program="${program}"]`)
    if (found === null) throw new Error(`${program} is not drawn yet`)
    return found
  })
  const opener = part.querySelector("[data-program-row] [aria-expanded='false']:not([aria-haspopup])")
  if (opener !== null) await act(async () => void fireEvent.click(opener))
  await act(async () => openMenu(within(part).getByRole("button", { name: `More for ${more}` })))
  await act(async () => void fireEvent.click(within(document.body).getByRole("menuitem", { name: item })))
}
