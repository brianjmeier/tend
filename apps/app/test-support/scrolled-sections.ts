export type ScrolledSections = { readonly to: string[]; readonly done: () => void }

export const scrolledSections = (): ScrolledSections => {
  const to: string[] = []
  const had = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    const kind = this.getAttribute("data-settings-section")
    if (kind !== null) to.push(kind)
  }
  return { to, done: () => void (HTMLElement.prototype.scrollIntoView = had) }
}
