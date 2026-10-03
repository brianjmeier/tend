
export const wirePath = (route: string): string => {
  const base = typeof document === "undefined" ? undefined : document.baseURI
  if (base === undefined) return route
  const resolved = new URL(route.replace(/^\//, ""), base)
  return `${resolved.pathname}${resolved.search}`
}

export const linkKind = (
  location: { protocol: string; pathname: string } = window.location,
): "home" | "away" =>
  location.pathname.startsWith("/h/") || location.protocol === "https:" ? "away" : "home"
