export type IsolatedAppearance = "light" | "dark"

export const appearanceFromMessage = (data: object): IsolatedAppearance | null => {
  const appearance = Reflect.get(data, "appearance")
  return appearance === "light" || appearance === "dark" ? appearance : null
}
