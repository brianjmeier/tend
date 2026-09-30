import type { StationPresenter } from "tend/kit"

export const presentPlanner: StationPresenter = ({ draw }) => {
  const tickets = (draw as { tickets?: readonly { identifier: string; title: string }[] } | null)?.tickets ?? []
  return { navigation: { label: "Plans", rows: tickets.map((ticket) => ({ id: ticket.identifier, title: `${ticket.identifier} ${ticket.title}`, target: { desk: ticket.identifier } })) } }
}
