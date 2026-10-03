export type OpenExternal = ((href: string) => boolean) | undefined;

export const openOutside = (openExternal: OpenExternal, href: string): void => {
	if (openExternal?.(href) === true) return;
	window.open(href, "_blank", "noopener,noreferrer");
};
