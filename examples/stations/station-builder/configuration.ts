/**
 * Installation-owned path defaults. The desktop's first-install source copier
 * replaces only these two JSON string sentinels in its copied configuration.
 * In the repository and in manually copied source they deliberately resolve to
 * null, leaving the ordinary entry's environment and home-directory defaults.
 */
const INSTALLED_TEMPLATES_ROOT = "__TEND_INSTALLED_TEMPLATES_ROOT__"
const INSTALLED_DRAFTS_ROOT = "__TEND_INSTALLED_DRAFTS_ROOT__"

const installedPath = (value: string): string | null =>
  value.startsWith("__TEND_INSTALLED_") ? null : value

export const installedTemplatesRoot: string | null = installedPath(INSTALLED_TEMPLATES_ROOT)
export const installedDraftsRoot: string | null = installedPath(INSTALLED_DRAFTS_ROOT)
