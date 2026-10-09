
export const withPromptBlock = (message: string, block: string | null): string =>
  block === null || block === "" ? message : `${message}\n\n${block}`
