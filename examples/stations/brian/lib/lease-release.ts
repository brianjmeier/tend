import { loadDurableFile } from "./durable-file";
import { messageOf } from "./errors";
import { leaseBookPath } from "./lease-paths";
import { decodeLeaseBook, EMPTY_BOOK, type LeaseBook } from "./pr-leases";

export type LeaseRelease = {
	book: () => Promise<LeaseBook>;
	release: (sessionId: string, pr: number) => Promise<unknown>;
	warn: (line: string) => void;
};

export const releaseLeasesOf = ({ book, release, warn }: LeaseRelease) => async (sessionId: string): Promise<void> => {
	let held: LeaseBook;
	try {
		held = await book();
	} catch (error) {
		warn(`could not read the PR lease book before ${sessionId} leaves: ${messageOf(error)}`);
		return;
	}
	const leases = held.leases.filter((lease) => lease.holder?.kind === "session" && lease.holder.id === sessionId);
	for (const lease of leases) await Promise.resolve(release(sessionId, lease.pr)).catch((error: unknown) => warn(`could not release #${lease.pr}'s lease for ${sessionId}: ${messageOf(error)}`));
};

export const fileLeaseBook = (environment: Readonly<Record<string, string | undefined>>) => async (): Promise<LeaseBook> => {
	const loaded = await loadDurableFile(leaseBookPath(environment), { decode: (value) => decodeLeaseBook(JSON.stringify(value)), missing: () => EMPTY_BOOK });
	if (!loaded.ok) throw new Error(loaded.error);
	return loaded.value;
};

export const releaseLeaseOperation = (prsStationId: string): string => `actions.${prsStationId}.releaseLease`;
