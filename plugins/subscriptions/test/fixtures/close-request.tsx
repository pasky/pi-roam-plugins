import assert from "node:assert/strict";
import {
	allow,
	type Contract,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { PiKeys } from "@earendil-works/pi-roam/v1/commands";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { fixturePage, type StandIn } from "./component.ts";
import { sidePaneId, TabNameReporters, tabArea } from "./tabs.tsx";

export function closeTabFixture(part: string) {
	const bare = sidePaneId(part);
	const routed = sidePaneId(part, ["background/route", "detail"]);
	const locked = sidePaneId(part, ["locked"]);
	const similar = sidePaneId(`${part}-other`, ["route"]);
	return {
		...tabArea(similar, [bare, locked, sidePaneId("pasky.other.pane"), routed], [locked]),
		expected: [bare, routed],
	};
}

export function CloseReady({ contract, session }: { readonly contract: Contract; readonly session: SessionId }) {
	const hold = useHeld(contract, { session }, []);
	const [ready, setReady] = useState(false);
	// Let the preceding reporters commit their passive useEvents subscriptions before emitting.
	useEffect(() => setReady(hold.kind === "ready"), [hold.kind]);
	return <span data-close-ready={ready ? session : undefined} hidden />;
}

export function closePage(sessions: readonly SessionId[], serve: readonly StandIn[]) {
	return fixturePage(
		{
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "This Pi",
				children: sessions.map((workspace) => ({
					workspace,
					kind: ids.kind("pi.sessions.session"),
					name: workspace,
				})),
			},
			serve: [
				{
					serve: (host) => {
						host.serve(
							PiKeys,
							() => ({
								keys: constant({}),
								admin: constant({}),
							}),
							{
								admit: (_params, principal) =>
									constant(
										principal.kind === "person" ? allow({ person: principal.person }) : deny("Signed out"),
									),
							},
						);
					},
				},
				...serve,
			],
			builtIns: [
				"things",
				"chrome",
				"commands",
				"preferences",
				"sessions",
				"transcript",
				"mentions",
				"layout",
				"coding",
			],
		},
		context,
	);
}

// Exercise the real registered reporters even though no pane body is mounted.
export async function assertCloseReporters<T>({
	contract,
	part,
	serve,
	request,
}: {
	readonly contract: Contract;
	readonly part: string;
	readonly serve: (host: Parameters<StandIn["serve"]>[0], setEmit: (emit: (value: T) => void) => void) => void;
	readonly request: T;
}) {
	const session = ids.session("close-primary");
	const otherSession = ids.session("close-other");
	const left = closeTabFixture(part);
	const rightId = sidePaneId(part, ["right"]);
	const right = tabArea(rightId, []);
	const otherId = sidePaneId(part, ["other"]);
	const other = tabArea(otherId, []);
	const lockedId = sidePaneId(part, ["not-closable"]);
	const locked = tabArea(lockedId, [], [lockedId]);
	const emits = new Map<SessionId, (value: T) => void>();
	const page = await closePage(
		[session, otherSession],
		[session, otherSession].map((id) => ({
			session: id,
			serve: (host) => serve(host, (emit) => emits.set(id, emit)),
		})),
	);
	try {
		const pieces = [[]];
		page.render(
			<>
				<TabNameReporters part={part} pieces={pieces} session={session} tabs={left.tabs} />
				<TabNameReporters part={part} pieces={pieces} session={session} tabs={right.tabs} />
				<TabNameReporters part={part} pieces={pieces} session={session} tabs={locked.tabs} />
				<TabNameReporters part={part} pieces={pieces} session={otherSession} tabs={other.tabs} />
				<CloseReady contract={contract} session={session} />
				<CloseReady contract={contract} session={otherSession} />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-close-ready]").length, 2));
		assert.deepEqual([left.closed, right.closed, locked.closed, other.closed], [[], [], [], []]);

		const emit = emits.get(session);
		const emitOther = emits.get(otherSession);
		assert.ok(emit);
		assert.ok(emitOther);
		emit(request);
		await waitFor(
			() => {
				assert.deepEqual(left.closed, [left.expected]);
				assert.deepEqual(right.closed, [[rightId]]);
			},
			{ timeout: 1000 },
		);
		assert.deepEqual(other.closed, []);

		emitOther(request);
		await waitFor(() => assert.deepEqual(other.closed, [[otherId]]));
		assert.equal(left.closed.length, 1);
		assert.equal(right.closed.length, 1);
		assert.deepEqual(locked.closed, []);
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
}
