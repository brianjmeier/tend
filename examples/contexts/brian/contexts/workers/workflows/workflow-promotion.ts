// workflow-promotion.ts — a node that turned out generic becomes a permanent
// context behind the person's press: `promote` stages a copy of its tree with
// `node.json` rewritten as the context's and opens a confirm ask on the
// Worker's row; `landPromotion` checks his answer and the bytes he saw, loads
// the tree as a new context, moves the node's sessions into it, releases the
// owned copy and drops the node.
import { join } from "node:path";

import type { ActionProps, ActionSection, Tend } from "tend";

import { confirmedAsk, requestIdOf, shortDigest, type Party } from "../lib/asks";
import { draftOf, readDraft, writeDraft } from "../replacement/context-replacement";
import { boundedProse } from "../lib/durable-file";
import { messageOf, quietly } from "../lib/errors";
import { landPromotionInput, promoteInput, type LandPromotionInput, type PromoteInput } from "./workflow-action-inputs";
import { ownerOf, promotingOwnerOf, requireNode } from "./workflow-callers";
import type { WorkflowIo } from "./workflow-io";
import { withNode, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

const CONTEXT_NAME = /^[a-z][a-z0-9-]{0,63}$/;

export const workflowPromotion = <Region, Card>(io: WorkflowIo<Region, Card>) => {
	const { records, now, draw } = io;

	/** The node's tree copied for the person to see, `node.json` rewritten as the permanent context's (`contextId` ← name, `owned: false`), the rest verbatim; laid down at `directory`. */
	const stagePromotedCopy = async (directory: string, record: WorkflowRecord, node: WorkflowNode, name: string): Promise<ReturnType<typeof draftOf>> => {
		const source = await readDraft(node.directory);
		const promotedNode = `${JSON.stringify(io.nodeFile(record, node, { name }), null, "\t")}\n`;
		const promoted = source.files.map((file) => (file.path === "node.json" ? { path: file.path, contents: Buffer.from(promotedNode, "utf8").toString("base64") } : file));
		await writeDraft(directory, promoted);
		return draftOf(promoted.map((file) => ({ path: file.path, bytes: new Uint8Array(Buffer.from(file.contents, "base64")) })));
	};

	/** The owned copy let go after a promotion; the daemon's refusal, when it has one, so the result can say the copy still stands. */
	const releaseRefusal = async (tend: Tend<Region, Card>, node: WorkflowNode): Promise<string | null> => {
		try {
			await tend.stations.release({ contextId: node.contextId });
			return null;
		} catch (error) {
			return `The owned copy "${node.contextId}" still stands: ${messageOf(error)}`;
		}
	};

	const promote: ActionSection<Region, Card> = {
		description:
			"Ask the person to keep a node as a permanent context named `name`, with a view, in the sidebar, detached from you; its sessions move with it. Call it from Workers after leaving the node. Opens a confirm ask on your row with your summary — end your turn; their answer reaches you as mail, then call landPromotion with the askId. Nothing changes until they allow it.",
		access: "context",
		delegable: true,
		input: promoteInput,
		run: async (tend: Tend<Region, Card>, input: PromoteInput, ctx: ActionProps) => {
			const owner = promotingOwnerOf(ctx, input.session);
			const record = await records.held(owner);
			const node = requireNode(record, input.node);
			if (!CONTEXT_NAME.test(input.name)) throw new Error(`"${input.name}" is not a context name: lowercase letters, digits and hyphens, starting with a letter.`);
			const summary = boundedProse(input.summary, "summary", 400);
			const directory = join(records.trees(owner), `${node.id}-promoted`);
			const copy = await stagePromotedCopy(directory, record, node, input.name);
			const askId = io.askIdFor();
			const from: Party = { kind: "session", id: owner };
			const question = `Promote node "${node.title}" to a permanent context "${input.name}"? ${summary} (${copy.manifest.files.length} files, ${shortDigest(copy.sourceDigest)}; its ${node.occupants.length} session(s) move with it; Tend builds it first and refuses a tree that does not compile.)`;
			io.asks.open({ id: askId, from, about: { kind: "context", id: node.contextId }, to: { kind: "you" }, question, kind: "confirm", options: [] });
			await records.update(owner, (held) => withNode(held, node.id, (current) => ({ ...current, promotion: { askId, name: input.name, directory, sourceDigest: copy.sourceDigest, manifest: copy.manifest, stagedAt: now() } })));
			return { askId, node: node.id, name: input.name, files: copy.manifest.files.length, digest: shortDigest(copy.sourceDigest), next: "End your turn. When the person's answer arrives as mail, call landPromotion with this askId." };
		},
	};

	const landPromotion: ActionSection<Region, Card> = {
		description:
			"Land a promotion the person allowed: checks their answer on the record, that the node's tree is still the bytes they saw, then publishes it as a permanent context, moves the node's sessions into it, releases the owned copy and drops the node. A refused ask, an open ask or a changed tree is refused with the reason; a release the daemon refuses leaves the copy standing and says so.",
		access: "context",
		input: landPromotionInput,
		run: async (tend: Tend<Region, Card>, input: LandPromotionInput, ctx: ActionProps) => {
			const owner = ownerOf(ctx);
			const record = await records.held(owner);
			const node = record.nodes.find((candidate) => candidate.promotion?.askId === input.askId);
			const staged = node?.promotion;
			if (node === undefined || staged === undefined) throw new Error(`No promotion of yours for ask "${input.askId}".`);
			confirmedAsk(io.asks, staged.askId, { again: "promote", refused: `promoting node "${node.id}"`, fresh: "promote" });
			const copy = await readDraft(staged.directory);
			if (copy.sourceDigest !== staged.sourceDigest) throw new Error(`The tree at ${staged.directory} changed since the person saw it (${shortDigest(staged.sourceDigest)} → ${shortDigest(copy.sourceDigest)}). Promote again.`);
			const receipt = await tend.stations.load({
				requestId: requestIdOf("promote", staged.askId),
				source: { machine: ctx.machine, directory: staged.directory, expectedManifest: staged.manifest },
				destinationName: staged.name,
				operation: { kind: "create" },
			});
			for (const occupant of node.occupants) await tend.sessions.move(occupant, receipt.contextId);
			const standing = await releaseRefusal(tend, node);
			const dropped = await records.update(owner, (held) => ({
				...held,
				nodes: held.nodes.filter((candidate) => candidate.id !== node.id),
				edges: held.edges.filter((edge) => edge.from !== node.id && edge.to !== node.id),
			}));
			await quietly(tend.board.patch({ session: owner, board: record.board, ops: [{ op: "unlink", id: node.shape }, { op: "set", id: node.shape, fields: { color: "green" } }] }));
			await draw(tend, dropped);
			return { ...receipt, moved: [...node.occupants], released: standing === null, ...(standing === null ? {} : { standing }) };
		},
	};

	return { promote, landPromotion };
};
