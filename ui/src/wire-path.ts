/**
 * Where the wire lives on this page. At home the daemon serves the page at
 * `/` and the routes at `/v1/…`; carried by the relay the page lives under
 * `/h/<hostId>/` (a `<base href>` in the served index says so) and the same
 * routes live under it. Every path the page speaks goes through here, so
 * the base is one fact in one place.
 */

/** An absolute path for a wire route, resolved against the page's base. */
export const wirePath = (route: string): string => {
  const base = typeof document === "undefined" ? undefined : document.baseURI
  if (base === undefined) return route
  const resolved = new URL(route.replace(/^\//, ""), base)
  return `${resolved.pathname}${resolved.search}`
}

/** Which door this page came through: `away` when the relay carried it
 *  (the page lives under `/h/<id>/`, or came over https), `home` at the
 *  daemon's own address. A fact for the bar, never a switch. */
export const linkKind = (
  location: { protocol: string; pathname: string } = window.location,
): "home" | "away" =>
  location.pathname.startsWith("/h/") || location.protocol === "https:" ? "away" : "home"
