
export const UUID_SLOT =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const NAMESPACE = /^[a-z][a-z0-9-]{0,63}$/;

export const validSlot = (slot: string): string => {
	if (!UUID_SLOT.test(slot)) throw new Error("The managed workspace slot id is invalid.");
	return slot;
};

export const validNamespace = (value: string): string => {
	if (!NAMESPACE.test(value)) throw new Error("The managed workspace namespace is invalid.");
	return value;
};
