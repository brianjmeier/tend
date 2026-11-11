declare const TEND_SHELL: string | undefined

export const OPENS_ON_HOME: boolean = typeof TEND_SHELL === "string" && TEND_SHELL === "gardens"
