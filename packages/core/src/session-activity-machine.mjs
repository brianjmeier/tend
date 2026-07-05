// session-activity-machine.mjs
// Hardened activity state machine for Pi lifecycle events (design informed by
// studying herdr's Pi integration; reimplemented for Tend's journal spine).
//
// Raw Pi events are too noisy to journal directly:
//   - turn_end fires between every turn of one agent loop → idle flap
//   - Pi auto-retries transient provider errors → a naive agent_end handler
//     publishes a false idle (or worse, a false failure) mid-retry
//   - Pi emits duplicate/late agent_end events during auto-retry
//   - /reload tears down and rebinds extension runtimes mid-run
//
// The machine absorbs all of that and emits a stable stream of
// (activity, message) pairs where activity is "turn" | "idle" | "blocked".
// It is pure with injectable timers; the caller owns persistence.

export const DEFAULT_IDLE_DEBOUNCE_MS = 250;
export const DEFAULT_RETRY_GRACE_MS = 2500;

// Transient provider/transport failures Pi will auto-retry. Only these hold
// the session in "turn" during the grace window and escalate to "blocked" if
// the retry never lands. Everything else settles to idle like a normal end.
export const RETRYABLE_ERROR_PATTERN =
	/overloaded|provider.?returned.?error|rate.?limit|too many requests|429|500|502|503|504|service.?unavailable|server.?error|internal.?error|network.?error|connection.?error|connection.?refused|connection.?lost|websocket.?closed|websocket.?error|other side closed|fetch failed|upstream.?connect|reset before headers|socket hang up|ended without|timed? out|timeout|terminated|retry delay/i;

/**
 * If the agent loop ended on a retryable provider error, return that error
 * message; otherwise undefined. `messages` is the AgentEndEvent messages array.
 */
export function retryableErrorMessage(messages) {
	if (!Array.isArray(messages)) return undefined;
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (!message || message.role !== "assistant") continue;
		if (message.stopReason !== "error") return undefined;
		const errorMessage = String(message.errorMessage ?? "");
		return RETRYABLE_ERROR_PATTERN.test(errorMessage) ? errorMessage : undefined;
	}
	return undefined;
}

/**
 * @param {object} options
 * @param {number} [options.idleDebounceMs] 0 publishes idle synchronously
 * @param {number} [options.retryGraceMs]
 * @param {(activity: "turn"|"idle"|"blocked", message?: string) => void} options.publish
 * @param {(fn: () => void, ms: number) => unknown} [options.setTimer]
 * @param {(id: unknown) => void} [options.clearTimer]
 */
export function createActivityMachine({
	idleDebounceMs = DEFAULT_IDLE_DEBOUNCE_MS,
	retryGraceMs = DEFAULT_RETRY_GRACE_MS,
	publish,
	setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
	clearTimer = (id) => globalThis.clearTimeout(id),
} = {}) {
	if (typeof publish !== "function") throw new Error("createActivityMachine requires a publish callback.");

	let agentActive = false;
	let retryHoldActive = false;
	let failureBlocked = false;
	let failureMessage;
	let blockedCount = 0;
	let blockedMessage;
	let lastActivity;
	let lastMessage;
	let idleTimer;
	let retryTimer;
	let disposed = false;

	function clearPendingTimers() {
		if (idleTimer !== undefined) clearTimer(idleTimer);
		if (retryTimer !== undefined) clearTimer(retryTimer);
		idleTimer = undefined;
		retryTimer = undefined;
	}

	function clearFailureState() {
		retryHoldActive = false;
		failureBlocked = false;
		failureMessage = undefined;
	}

	function desired() {
		if (blockedCount > 0) return { activity: "blocked", message: blockedMessage };
		if (failureBlocked) return { activity: "blocked", message: failureMessage };
		if (agentActive || retryHoldActive) return { activity: "turn", message: undefined };
		return { activity: "idle", message: undefined };
	}

	function publishState(force = false) {
		if (disposed) return;
		const next = desired();
		if (!force && next.activity === lastActivity && next.message === lastMessage) return;
		lastActivity = next.activity;
		lastMessage = next.message;
		publish(next.activity, next.message);
	}

	function scheduleIdle() {
		clearPendingTimers();
		clearFailureState();
		if (idleDebounceMs <= 0) {
			publishState();
			return;
		}
		idleTimer = setTimer(() => {
			idleTimer = undefined;
			publishState();
		}, idleDebounceMs);
	}

	function holdForRetry(message) {
		clearPendingTimers();
		retryHoldActive = true;
		failureBlocked = false;
		failureMessage = message;
		publishState();
		retryTimer = setTimer(() => {
			retryTimer = undefined;
			retryHoldActive = false;
			failureBlocked = true;
			publishState();
		}, retryGraceMs);
	}

	return {
		agentStart() {
			clearPendingTimers();
			clearFailureState();
			agentActive = true;
			publishState();
		},

		agentEnd(messages) {
			// Pi can emit duplicate/late end events while auto-retry already holds
			// the session in "turn". An unqualified duplicate must not cancel the
			// hold and publish a false idle.
			if (!agentActive) return;
			agentActive = false;

			const message = retryableErrorMessage(messages);
			if (message) {
				holdForRetry(message);
				return;
			}
			scheduleIdle();
		},

		// Heartbeat: republish "turn" so lastActivityAt stays fresh across long
		// multi-turn loops. Never invents activity the machine is not in.
		pulse() {
			if (desired().activity !== "turn") return;
			publishState(true);
		},

		// A reload can replace the extension runtime mid-run without another
		// agent_start. Re-derive from the live agent state and force-publish.
		reset(active) {
			clearPendingTimers();
			clearFailureState();
			blockedCount = 0;
			blockedMessage = undefined;
			agentActive = active === true;
			publishState(true);
		},

		// External blockers (approvals, questions) pin "blocked" by count so
		// stacked blockers unwind without losing the label of the newest one.
		blocked(active, label) {
			if (!active) {
				blockedCount = Math.max(0, blockedCount - 1);
				if (blockedCount === 0) blockedMessage = undefined;
				publishState();
				return;
			}
			clearPendingTimers();
			blockedCount += 1;
			blockedMessage = label;
			publishState();
		},

		dispose() {
			clearPendingTimers();
			disposed = true;
		},
	};
}
