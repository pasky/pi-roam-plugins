// The sidebar in the real app: side agents' badges and the folding of what is nested below a session. A full page, as
// both are drawn into rows Pi Roam's own rail makes.

import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type KindName,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SideAgentStore } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("badges side agents, folds a subtree by its number with the hidden state beside it, and unfolds on arrival", async () => {
	const page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser, server, as } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "person", person: as.person } as const;
		const make = (kind: KindName, workspace: WorkspaceId, name: string) =>
			store.makeWorkspace(
				{ kind, workspace, name, input: kind === Project.name ? { folder: tmpdir() } : {}, by },
				context,
			);
		const says = (row: WorkspaceId, attention: "none" | "working") =>
			store.setFacts({ row, kind: SessionWorkspace.name, attention, touchedAt: Date.now() as EpochMs }, context);
		const project = await make(Project.name, store.pi, "Project");
		const main = await make(SessionWorkspace.name, project, "Main work");
		const child = await make(SessionWorkspace.name, project, "Parser rewritten, tests green");
		const grandchild = await make(SessionWorkspace.name, project, "fix-lexer");
		const long = await make(SessionWorkspace.name, project, "Benchmarks run");
		const short = await make(SessionWorkspace.name, project, "Done");
		const record = (session: WorkspaceId, agentId: string, parent: WorkspaceId, depth: number) =>
			server.host.root(async (root) => {
				const agents = await root.get(SideAgentStore, {});
				await agents.putAgent(
					{
						record: {
							session: sessionOf(session),
							agentId,
							parentSession: sessionOf(parent),
							parentAgentId: null,
							depth,
							workspace: project,
							machine: "none" as MachineId,
							repoRoot: "/r",
							parentRepo: "/r",
							parentBranch: "",
							worktreePath: `/r-agent-worktree-000${depth + 1}`,
							branch: `side-agent/${agentId}`,
							archived: false,
							createdAt: Date.now() as EpochMs,
						},
					},
					root,
				);
			}, context);
		await record(child, "rewrite-parser", main, 1);
		await record(grandchild, "fix-lexer", child, 2);
		await record(long, "rewrite-the-tokenizer-and-parser", main, 1);
		await record(short, "docs", main, 1);

		const item = (id: WorkspaceId) => `document.querySelector('[data-coding-item="${id}"]')`;
		const badge = (id: WorkspaceId) => `${item(id)}?.querySelector('[data-pasky-side-agent-host]')?.textContent`;
		const visible = (id: WorkspaceId) => `${item(id)}?.checkVisibility()`;
		const fold = (id: WorkspaceId) => `[data-coding-item="${id}"] .pasky-side-agent-fold`;

		await page.open(`/w/${store.pi}/${project}?app=pi.coding.app`);
		await browser.wait(`${badge(child)} === "⎇2rewrite-parser"`);
		// Named by its id still: said once.
		await browser.wait(`${badge(grandchild)} === "⎇3" && ${visible(grandchild)}`);

		// A trimmed id is whole in the row's tooltip, with the summary; one that fits leaves the tooltip to the rail.
		const hover = async (id: WorkspaceId) => {
			const at = await browser.evaluate<{ x: number; y: number }>(`(() => {
				const box = ${item(id)}.querySelector(".pasky-side-agent-id").getBoundingClientRect();
				return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
			})()`);
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", button: "none", ...at });
		};
		const title = (id: WorkspaceId) => `${item(id)}.querySelector("[data-coding-row]").title`;
		await hover(long);
		await browser.wait(`${title(long)} === "rewrite-the-tokenizer-and-parser\\nBenchmarks run"`);
		await hover(short);
		await browser.wait(`${item(short)}.querySelector("[data-coding-row]").matches(":hover")`);
		assert.equal(await browser.evaluate(title(short)), "");

		await browser.click(fold(child));
		await browser.wait(`${visible(grandchild)} === false && ${visible(child)}`);
		await says(grandchild, "working");
		await browser.wait(
			`${item(child)}.querySelector('.pasky-side-agent-rollup [data-session-mark="working"]') !== null`,
		);
		// The parent's own state stays its own.
		assert.equal(await browser.evaluate(`${item(child)}.querySelector('[data-coding-status]').childElementCount`), 0);
		await browser.click(fold(main));
		await browser.wait(`${visible(child)} === false && ${visible(main)}`);
		await browser.wait(
			`${item(main)}.querySelector('.pasky-side-agent-rollup [data-session-mark="working"]') !== null`,
		);

		await page.open(`/w/${store.pi}/${project}/${grandchild}?app=pi.coding.app`);
		await browser.wait(`${visible(grandchild)} && ${visible(child)}`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
