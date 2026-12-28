// Jump to session by number (Cmd+E ", Ctrl+E " off a Mac, then the number): nothing opens; while digits are awaited the
// sidebar's numbers stand out (rail.css). Any other key, a click or leaving the window ends the wait.

import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { railStore } from "./model.ts";
import { type SessionNumber, typedNumber } from "./numbering.ts";
import { railPlugin } from "./plugin.ts";

export const JumpToSession: Command = {
	id: railPlugin.id("jump"),
	title: messages.message("jump"),
	keys: ["mod+e shift+'"],
};

/** On the document's root while digits are awaited. */
const AWAITING = "data-pasky-rail-jumping";

/** The digit of a press, by its key's place where the layout types digits with Shift (Czech, French). */
function digitOf(event: KeyboardEvent): string | undefined {
	if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
	return /^\d$/.test(event.key) ? event.key : /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1];
}

/** Takes the digits typed next and hands `go` the session they name; answers what ends the wait. */
export function awaitNumber(numbers: readonly SessionNumber[], go: (session: SessionId) => void): () => void {
	let digits = "";
	const listening = new AbortController();
	const { signal } = listening;
	const end = () => {
		listening.abort();
		document.documentElement.removeAttribute(AWAITING);
	};
	const pick = (number: number | undefined) => {
		end();
		const found = numbers.find((each) => each.number === number);
		if (found !== undefined) go(found.session);
	};
	const pressed = (event: KeyboardEvent) => {
		if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
		const digit = digitOf(event);
		if (digit === undefined && event.key !== "Enter" && event.key !== "Escape") {
			end();
			return;
		}
		event.preventDefault();
		event.stopImmediatePropagation();
		if (event.key === "Escape") end();
		else if (digit === undefined) pick(digits === "" ? undefined : Number(digits));
		else {
			const typed = typedNumber(
				numbers.map(({ number }) => number),
				digits,
				digit,
			);
			digits = typed.digits;
			if (typed.go !== undefined) pick(typed.go);
		}
	};
	document.documentElement.setAttribute(AWAITING, "");
	// In the capture phase, before the composer that keeps the focus: a two-step key is the longest a command's can be.
	window.addEventListener("keydown", pressed, { capture: true, signal });
	window.addEventListener("pointerdown", end, { capture: true, signal });
	window.addEventListener("blur", end, { signal });
	return end;
}

/** How long a jump keeps looking for its row: the page moves there, and folded levels load, meanwhile. */
const REVEAL_MS = 5000;

/** How long arriving at a session has to unfold its levels itself, before the ones folded by hand are unfolded here. */
const ARRIVAL_MS = 150;

/** Scrolls the sidebar to `session`'s row, unfolding the projects above it that arriving there leaves folded. */
export function reveal(session: WorkspaceId): void {
	const { sessions, projects } = railStore.read();
	const above: WorkspaceId[] = [];
	for (let at = sessions.find(({ row }) => row === session)?.parent; at !== undefined; at = projects.get(at)?.parent)
		above.unshift(at);
	const start = performance.now();
	let arrived: number | undefined;
	const look = (now: number) => {
		const row = document.querySelector<HTMLElement>(`[data-coding-row=${JSON.stringify(session)}]`);
		if (row?.checkVisibility()) {
			row.scrollIntoView({ block: "nearest" });
			return;
		}
		if (location.pathname.includes(session)) arrived ??= now;
		if (arrived !== undefined && now - arrived > ARRIVAL_MS)
			for (const project of above)
				document
					.querySelector<HTMLElement>(`[data-coding-fold=${JSON.stringify(project)}][aria-expanded="false"]`)
					?.click();
		if (now - start < REVEAL_MS) requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
}
