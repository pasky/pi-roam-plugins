import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { computeNestedSessionOrder } from "../nesting-order.ts";
import {
	allocateWorktree,
	deduplicateAgentId,
	firstWords,
	inspectWorktreeLocks,
	parseSlotIndex,
	readActiveLock,
	reclaimWorktreeLock,
	releaseWorktreeLock,
	resolveRepoContext,
	restoreWorktree,
	runStartScript,
	slotDirName,
	slugifyAgentHint,
} from "../worktree.ts";

function runGit(cwd: string, args: readonly string[]): string {
	return execFileSync("git", ["-C", cwd, ...args], {
		encoding: "utf8",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Test",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "Test",
			GIT_COMMITTER_EMAIL: "test@example.com",
		},
	}).trim();
}

function makeTempRepo(name = "demo"): { readonly root: string; readonly repo: string; cleanup: () => void } {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "side-agents-test-")));
	const repo = join(root, name);
	mkdirSync(repo, { recursive: true });
	runGit(repo, ["init", "-b", "main"]);
	writeFileSync(join(repo, "README.md"), "# Demo\n");
	runGit(repo, ["add", "README.md"]);
	runGit(repo, ["commit", "-m", "initial"]);
	return {
		root,
		repo,
		cleanup: () => rmSync(root, { recursive: true, force: true }),
	};
}

test("slugifyAgentHint, deduplicateAgentId, and slot naming", () => {
	assert.equal(slugifyAgentHint("Fix auth leak!\nsecond line"), "fix-auth-leak");
	assert.equal(slugifyAgentHint("side-agent/My_Feature"), "my-feature");
	assert.equal(slugifyAgentHint("   !!!   "), "task");
	assert.equal(slugifyAgentHint("a".repeat(80)).length, 48);
	assert.equal(firstWords("It's the weekly workflow, can you fix it?"), "weekly-workflow-fix");
	assert.equal(firstWords("  — \n"), "");

	const taken = new Set(["fix-auth", "fix-auth-2"]);
	assert.equal(deduplicateAgentId("Fix Auth", taken), "fix-auth-3");
	assert.equal(deduplicateAgentId("fresh", taken), "fresh");

	assert.equal(slotDirName("demo", 1), "demo-agent-worktree-0001");
	assert.equal(parseSlotIndex("demo", "demo-agent-worktree-0001"), 1);
	assert.equal(parseSlotIndex("demo", "demo-agent-worktree-0042"), 42);
	assert.equal(parseSlotIndex("demo", "other-agent-worktree-0001"), undefined);
	assert.equal(parseSlotIndex("demo", "demo-agent-worktree-12"), undefined);
});

test("computeNestedSessionOrder nests children under parents while preserving relative order", () => {
	const domOrder = ["s-top-new", "s-grandchild", "s-child-2", "s-parent", "s-child-1", "s-orphan"];
	const parents = new Map<string, string | null>([
		["s-top-new", null],
		["s-parent", null],
		["s-child-1", "s-parent"],
		["s-child-2", "s-parent"],
		["s-grandchild", "s-child-2"],
		["s-orphan", "s-archived-parent"],
	]);

	assert.deepEqual(computeNestedSessionOrder(domOrder, parents), [
		{ id: "s-top-new", nestLevel: 0 },
		{ id: "s-parent", nestLevel: 0 },
		{ id: "s-child-2", nestLevel: 1 },
		{ id: "s-grandchild", nestLevel: 2 },
		{ id: "s-child-1", nestLevel: 1 },
		{ id: "s-orphan", nestLevel: 0 },
	]);
});

test("worktree allocation, reuse, lock ownership, dirty skip, parent protection, and nested checkout", async () => {
	const { repo, cleanup } = makeTempRepo("demo");
	try {
		const env = new NodeExecutionEnv({ cwd: repo });

		// Create a project-local `.pi/side-agent-start.sh` to verify symlinking + execution.
		mkdirSync(join(repo, ".pi"), { recursive: true });
		const startSh = join(repo, ".pi/side-agent-start.sh");
		writeFileSync(startSh, `#!/usr/bin/env bash\nset -euo pipefail\necho "ran:$1:$3:$PI_SIDE_PARENT_BRANCH"\n`);
		chmodSync(startSh, 0o755);

		const ctx = BACKGROUND_CONTEXT;
		const repoCtx = await resolveRepoContext(env, repo, ctx);
		assert.ok(repoCtx !== null);
		assert.equal(repoCtx.mainRepoRoot, repo);

		// 1) First allocation creates slot 0001 and writes `.pi/active.lock`.
		const s1 = "sess-1" as SessionId;
		const a1 = await allocateWorktree(
			env,
			{
				repo: repoCtx,
				hint: "Fix Auth",
				existingAgentIds: new Set(),
				protectedWorktreePaths: new Set(),
				session: s1,
				parentSession: null,
				parentAgentId: null,
				depth: 1,
				parentBranch: "",
			},
			ctx,
		);
		assert.equal(a1.agentId, "fix-auth");
		assert.equal(a1.branch, "side-agent/fix-auth");
		assert.equal(a1.reused, false);
		assert.ok(a1.worktreePath.endsWith("demo-agent-worktree-0001"));
		assert.ok(lstatSync(join(a1.worktreePath, ".pi/side-agent-start.sh")).isSymbolicLink());

		const lock1 = await readActiveLock(env, a1.worktreePath, ctx);
		assert.equal(lock1?.session, s1);
		assert.equal(lock1?.parentRepo, repo);
		assert.equal(lock1?.parentBranch, "");

		// Run `.pi/side-agent-start.sh` and verify env/args.
		const startRes = await runStartScript(
			env,
			{
				mainRepoRoot: a1.mainRepoRoot,
				parentRepo: a1.parentRepo,
				parentBranch: a1.parentBranch,
				worktreePath: a1.worktreePath,
				agentId: a1.agentId,
				depth: 1,
			},
			ctx,
		);
		assert.equal(startRes.ok, true);
		assert.equal(startRes.output, `ran:${repo}:fix-auth:`);

		// 2) While slot 0001 is locked, second allocation deduplicates slug & creates slot 0002.
		const s2 = "sess-2" as SessionId;
		const a2 = await allocateWorktree(
			env,
			{
				repo: repoCtx,
				hint: "Fix Auth",
				existingAgentIds: new Set(["fix-auth"]),
				protectedWorktreePaths: new Set(),
				session: s2,
				parentSession: null,
				parentAgentId: null,
				depth: 1,
				parentBranch: "",
			},
			ctx,
		);
		assert.equal(a2.agentId, "fix-auth-2");
		assert.ok(a2.worktreePath.endsWith("demo-agent-worktree-0002"));

		// Make an unmerged commit in slot 0001 so we can verify reuse preserves unmerged branch refs!
		writeFileSync(join(a1.worktreePath, "feature.txt"), "hello\n");
		runGit(a1.worktreePath, ["add", "feature.txt"]);
		runGit(a1.worktreePath, ["commit", "-m", "unmerged feature"]);

		// 3) Nested spawn from inside slot 0001 passes `a1.mainRepoRoot` as `poolRootOverride` so it shares the pool.
		const nestedRepoCtx = await resolveRepoContext(env, a1.worktreePath, ctx, a1.mainRepoRoot);
		assert.ok(nestedRepoCtx !== null);
		assert.equal(nestedRepoCtx.mainRepoRoot, repo);
		assert.equal(nestedRepoCtx.checkoutRoot, a1.worktreePath);

		const sNested = "sess-nested" as SessionId;
		const aNested = await allocateWorktree(
			env,
			{
				repo: nestedRepoCtx,
				hint: "subtask",
				existingAgentIds: new Set(["fix-auth", "fix-auth-2"]),
				protectedWorktreePaths: new Set(),
				session: sNested,
				parentSession: s1,
				parentAgentId: "fix-auth",
				depth: 2,
				parentBranch: "side-agent/fix-auth",
			},
			ctx,
		);
		assert.equal(aNested.parentBranch, "side-agent/fix-auth");
		assert.equal(aNested.parentRepo, a1.worktreePath);
		assert.ok(existsSync(join(aNested.worktreePath, "feature.txt")));

		// 4) Wrong session cannot release s1's lock; right session can.
		assert.equal(await releaseWorktreeLock(env, a1.worktreePath, s2, ctx), false);
		assert.equal(await releaseWorktreeLock(env, a1.worktreePath, s1, ctx), true);

		// 5) Parent slot protection: while `a1.worktreePath` is protected, a new spawn skips 0001 even though unlocked.
		const s3 = "sess-3" as SessionId;
		const a3 = await allocateWorktree(
			env,
			{
				repo: repoCtx,
				hint: "other",
				existingAgentIds: new Set(["fix-auth", "fix-auth-2", "subtask"]),
				protectedWorktreePaths: new Set([a1.worktreePath]),
				session: s3,
				parentSession: null,
				parentAgentId: null,
				depth: 1,
				parentBranch: "",
			},
			ctx,
		);
		assert.ok(a3.worktreePath.endsWith("demo-agent-worktree-0004"));

		// 6) Once unprotected, slot 0001 is reused cleanly AND unmerged `side-agent/fix-auth` still exists!
		const s4 = "sess-4" as SessionId;
		const a4 = await allocateWorktree(
			env,
			{
				repo: repoCtx,
				hint: "reuse-me",
				existingAgentIds: new Set(["fix-auth", "fix-auth-2", "subtask", "other"]),
				protectedWorktreePaths: new Set(),
				session: s4,
				parentSession: null,
				parentAgentId: null,
				depth: 1,
				parentBranch: "",
			},
			ctx,
		);
		assert.equal(a4.reused, true);
		assert.equal(a4.worktreePath, a1.worktreePath);
		// Unmerged branch ref survived slot recycling!
		const refCheck = runGit(repo, ["show-ref", "--verify", "refs/heads/side-agent/fix-auth"]);
		assert.ok(refCheck.includes("refs/heads/side-agent/fix-auth"));

		// 7) Restore s1: its original slot (0001) was recycled, so restoreWorktree re-homes it into a free slot!
		await releaseWorktreeLock(env, a2.worktreePath, s2, ctx);
		const restored = await restoreWorktree(
			env,
			{
				mainRepoRoot: repo,
				branch: "side-agent/fix-auth",
				agentId: "fix-auth",
				session: s1,
				parentSession: null,
				parentAgentId: null,
				depth: 1,
				parentRepo: repo,
				parentBranch: "",
				protectedWorktreePaths: new Set(),
				occupiedWorktreePaths: new Set(),
			},
			ctx,
		);
		assert.equal(restored.fresh, true);
		assert.equal(restored.worktreePath, a2.worktreePath);
		assert.ok(existsSync(join(restored.worktreePath, "feature.txt")));

		// 8) Orphan lock inspection & reclaim.
		const scan = await inspectWorktreeLocks(env, repo, new Set([s1, s3, sNested]), ctx);
		const slot1 = scan.slots.find((s) => s.worktreePath === a1.worktreePath);
		assert.equal(slot1?.locked, true);
		assert.equal(slot1?.orphan, true); // s4 is not in activeSessionIds
		const slot2 = scan.slots.find((s) => s.worktreePath === a2.worktreePath);
		assert.equal(slot2?.orphan, false); // s1 is active

		await assert.rejects(() => reclaimWorktreeLock(env, repo, repo, ctx), /Refusing to reclaim/);
		assert.equal(await reclaimWorktreeLock(env, repo, a1.worktreePath, ctx), true);
		assert.equal(await readActiveLock(env, a1.worktreePath, ctx), null);
	} finally {
		cleanup();
	}
});

test("allocation never reuses a clean slot locked with `git worktree lock`", async () => {
	const { repo, cleanup } = makeTempRepo("demo");
	try {
		const env = new NodeExecutionEnv({ cwd: repo });
		const ctx = BACKGROUND_CONTEXT;
		const repoCtx = await resolveRepoContext(env, repo, ctx);
		assert.ok(repoCtx !== null);

		const slot1 = join(repo, "..", slotDirName("demo", 1));
		const slot2 = join(repo, "..", slotDirName("demo", 2));
		runGit(repo, ["worktree", "add", "-b", "side-agent/kept", slot1]);
		runGit(repo, ["worktree", "add", "-b", "side-agent/kept-too", slot2]);
		runGit(repo, ["worktree", "lock", "--reason", "preserve this", slot1]);
		runGit(repo, ["worktree", "lock", slot2]);

		const allocate = (hint: string) =>
			allocateWorktree(
				env,
				{
					repo: repoCtx,
					hint,
					existingAgentIds: new Set(),
					protectedWorktreePaths: new Set(),
					session: `sess-${hint}` as SessionId,
					parentSession: null,
					parentAgentId: null,
					depth: 1,
					parentBranch: "",
				},
				ctx,
			);

		const fresh = await allocate("fresh");
		assert.equal(fresh.reused, false);
		assert.ok(fresh.worktreePath.endsWith("demo-agent-worktree-0003"));
		assert.equal(runGit(slot1, ["branch", "--show-current"]), "side-agent/kept");
		assert.equal(runGit(slot2, ["branch", "--show-current"]), "side-agent/kept-too");

		// Unlocking makes the slot reusable again.
		runGit(repo, ["worktree", "unlock", slot1]);
		const reused = await allocate("reused");
		assert.equal(reused.reused, true);
		assert.equal(reused.worktreePath, realpathSync(slot1));
	} finally {
		cleanup();
	}
});

test("spawning from a project that is itself a linked git worktree uses that project's name, pool, and .pi scripts", async () => {
	const { root, repo: upstream, cleanup } = makeTempRepo("irssi-llmagent");
	try {
		// Create a project checkout `muaddib` that is itself a linked git worktree of `irssi-llmagent`.
		const muaddib = join(root, "muaddib");
		runGit(upstream, ["worktree", "add", "-b", "muaddib", muaddib, "HEAD"]);

		// Put `.pi/side-agent-start.sh` ONLY inside `muaddib/.pi/` (not `irssi-llmagent/.pi/`).
		mkdirSync(join(muaddib, ".pi"), { recursive: true });
		const startSh = join(muaddib, ".pi/side-agent-start.sh");
		writeFileSync(startSh, `#!/usr/bin/env bash\nset -euo pipefail\necho "muaddib-boot:$1:$3"\n`);
		chmodSync(startSh, 0o755);

		const env = new NodeExecutionEnv({ cwd: muaddib });
		const ctx = BACKGROUND_CONTEXT;
		const repoCtx = await resolveRepoContext(env, muaddib, ctx);
		assert.ok(repoCtx !== null);
		assert.equal(repoCtx.mainRepoRoot, muaddib);
		assert.equal(repoCtx.repoBasename, "muaddib");

		const allocated = await allocateWorktree(
			env,
			{
				repo: repoCtx,
				hint: "check-bot",
				existingAgentIds: new Set(),
				protectedWorktreePaths: new Set(),
				session: "sess-muaddib" as SessionId,
				parentSession: null,
				parentAgentId: null,
				depth: 1,
				parentBranch: "",
			},
			ctx,
		);
		assert.ok(allocated.worktreePath.endsWith("muaddib-agent-worktree-0001"));
		assert.equal(allocated.mainRepoRoot, muaddib);
		assert.equal(allocated.parentRepo, muaddib);
		assert.ok(lstatSync(join(allocated.worktreePath, ".pi/side-agent-start.sh")).isSymbolicLink());

		const boot = await runStartScript(
			env,
			{
				mainRepoRoot: allocated.mainRepoRoot,
				parentRepo: allocated.parentRepo,
				parentBranch: allocated.parentBranch,
				worktreePath: allocated.worktreePath,
				agentId: allocated.agentId,
				depth: 1,
			},
			ctx,
		);
		assert.equal(boot.ok, true);
		assert.equal(boot.output, `muaddib-boot:${muaddib}:check-bot`);
	} finally {
		cleanup();
	}
});

test("never deletes an existing directory, and restores no agent into a checkout outside the pool", async () => {
	const { repo, cleanup } = makeTempRepo("demo");
	try {
		const env = new NodeExecutionEnv({ cwd: repo });
		const ctx = BACKGROUND_CONTEXT;
		const repoCtx = (await resolveRepoContext(env, repo, ctx))!;
		const slot1 = join(repo, "..", slotDirName("demo", 1));
		mkdirSync(slot1);
		writeFileSync(join(slot1, "work.txt"), "unsaved");
		const common = {
			session: "s" as SessionId,
			parentSession: null,
			parentAgentId: null,
			depth: 1,
			parentBranch: "",
		};
		const none = { existingAgentIds: new Set<string>(), protectedWorktreePaths: new Set<string>() };

		// The pool cannot be listed: every slot looks free.
		const blind = new Proxy(env, {
			get: (target, key) =>
				key === "listDir"
					? async () => ({ ok: false, error: new Error("unreadable") })
					: typeof Reflect.get(target, key) === "function"
						? Reflect.get(target, key).bind(target)
						: Reflect.get(target, key),
		});
		await assert.rejects(
			allocateWorktree(blind, { repo: repoCtx, hint: "x", ...common, ...none }, ctx),
			/unreadable/,
		);
		assert.equal(readFileSync(join(slot1, "work.txt"), "utf8"), "unsaved");

		runGit(repo, ["checkout", "-q", "-b", "side-agent/mine"]);
		const restore = (occupied: string[]) =>
			restoreWorktree(
				env,
				{
					...common,
					...none,
					occupiedWorktreePaths: new Set(occupied),
					mainRepoRoot: repo,
					branch: "side-agent/mine",
					agentId: "mine",
					parentRepo: repo,
				},
				ctx,
			);
		await assert.rejects(restore([]), /no side-agent worktree/);

		// Another active agent works on the branch, its lock file gone.
		runGit(repo, ["checkout", "-q", "main"]);
		const slot2 = join(realpathSync(join(repo, "..")), slotDirName("demo", 2));
		runGit(repo, ["worktree", "add", "-q", slot2, "side-agent/mine"]);
		await assert.rejects(restore([slot2]), /in use by another/);
		assert.equal((await restore([])).worktreePath, slot2);
	} finally {
		cleanup();
	}
});
