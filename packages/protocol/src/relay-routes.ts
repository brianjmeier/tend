export const RELAY_DOORS = ["pipe"] as const
export type RelayDoor = (typeof RELAY_DOORS)[number]
