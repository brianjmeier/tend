/** The shell's one door out of Tend: a link goes through the app's port where one is installed, and opens a new window where none is (the browser harness, the mobile web). */
export type OpenExternal = ((href: string) => boolean) | undefined;

export const openOutside = (openExternal: OpenExternal, href: string): void => {
	if (openExternal?.(href) === true) return;
	window.open(href, "_blank", "noopener,noreferrer");
};
