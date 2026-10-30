const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`

export const toSendWords = (count: number): string => (count === 0 ? "Nothing to send" : `${counted(count, "comment")} to send`)

export const sentWords = (sent: number, to: string): string => `Sent ${sent} to ${to}`
