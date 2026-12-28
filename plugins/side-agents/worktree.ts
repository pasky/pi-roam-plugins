// Git worktree pool manager over Pi Roam's `ExecutionEnv` (works on This device, SSH hosts, and Radius machines):
// - Deterministic sibling pool: `../<repoBasename>-agent-worktree-####`
// - Reuses clean slots without a Pi or `git worktree lock` lock, protects parent worktrees while nested children live, prunes merged old branches
// - Symlinks `.pi/side-agent-*` from the main repo into each worktree
// - Writes `.pi/active.lock` with parentRepo/parentBranch/agentId metadata so `.pi/side-agent-finish.sh` needs no
//   persistent shell env vars
// - Supports clean Archive lock release, Restore in-place or re-homing, and orphan lock inspection/reclaim

import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";

/** Prefix for all side-agent git branches. */
export const SIDE_AGENT_BRANCH_PREFIX = "side-agent/";

/** Name of the per-worktree lock file relative to the worktree root. */
export const ACTIVE_LOCK_REL = ".pi/active.lock";

/** On-disk JSON payload written to `<worktree>/.pi/active.lock`. */
export type ActiveLockPayload = {
	readonly agentId: string;
	readonly session: string;
	readonly parentSession: string | null;
	readonly parentAgentId: string | null;
	readonly depth: number;
	readonly branch: string;
	readonly repoRoot: string;
	readonly parentRepo: string;
	readonly parentBranch: string;
	readonly startedAt: string;
};

/** Resolved git repository context for a spawning folder. */
export type RepoContext = {
	/** Main repository root (shared across all worktrees). */
	readonly mainRepoRoot: string;
	/** The checkout root of the spawning folder (main repo for depth 1, parent worktree for depth 2+). */
	readonly checkoutRoot: string;
	/** Current HEAD commit hash of `checkoutRoot`. */
	readonly headCommit: string;
	/** Current branch name of `checkoutRoot`, or empty string if detached. */
	readonly currentBranch: string;
	/** Basename of `mainRepoRoot`. */
	readonly repoBasename: string;
	/** Parent directory containing `mainRepoRoot` and sibling worktree slots. */
	readonly poolParentDir: string;
};

/** Result of allocating a worktree slot for a new side agent. */
export type AllocatedWorktree = {
	readonly agentId: string;
	readonly branch: string;
	readonly worktreePath: string;
	readonly mainRepoRoot: string;
	readonly parentRepo: string;
	readonly parentBranch: string;
	readonly headCommit: string;
	readonly reused: boolean;
	readonly warnings: readonly string[];
	/** Free worktrees passed over because of uncommitted files. */
	readonly dirty: readonly string[];
};

/** Result of restoring a worktree for an unarchived side agent. */
export type RestoredWorktree = {
	readonly worktreePath: string;
	readonly branch: string;
	readonly movedFrom?: string;
	readonly recreatedBranch?: boolean;
	/** Free worktrees passed over because of uncommitted files; left out when none was looked for. */
	readonly dirty?: readonly string[];
};

/** One inspected worktree slot for the management / orphan cleanup UI. */
export type InspectedSlot = {
	readonly worktreePath: string;
	readonly branch: string;
	readonly locked: boolean;
	readonly orphan: boolean;
	readonly dirty: boolean;
	readonly agentId: string | null;
	readonly session: SessionId | null;
	readonly startedAt: string | null;
};

const MAX_SLUG_LEN = 48;
const SLOT_SCAN_WIDTH = 4;

/** Convert a freeform task description or hint into a safe kebab-case branch/agent slug. */
export function slugifyAgentHint(input: string): string {
	const firstLine = input.trim().split(/\r?\n/, 1)[0] ?? "";
	const cleaned = firstLine
		.toLowerCase()
		.replace(/^side-agent\//, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	if (cleaned.length === 0) return "task";
	if (cleaned.length <= MAX_SLUG_LEN) return cleaned;
	const cut = cleaned.slice(0, MAX_SLUG_LEN).replace(/-+$/, "");
	return cut.length > 0 ? cut : "task";
}

/** The first `count` words of a message's first line, as the name hint of a manually started side agent. */
export function firstWords(message: string, count = 3): string {
	const line = message.trim().split(/\r?\n/, 1)[0] ?? "";
	return line
		.split(/\s+/)
		.filter((word) => /[a-z0-9]/i.test(word))
		.slice(0, count)
		.join(" ");
}

/** Choose a unique agent ID by appending `-2`, `-3`, ... against `taken` (all lowercase). */
export function deduplicateAgentId(baseSlug: string, taken: ReadonlySet<string>): string {
	const base = slugifyAgentHint(baseSlug);
	if (!taken.has(base)) return base;
	for (let n = 2; n < 10_000; n++) {
		const candidate = `${base}-${n}`;
		if (!taken.has(candidate)) return candidate;
	}
	return `${base}-${Date.now()}`;
}

/** Format a 1-based slot number into `<repoBasename>-agent-worktree-0001`. */
export function slotDirName(repoBasename: string, index: number): string {
	return `${repoBasename}-agent-worktree-${String(index).padStart(SLOT_SCAN_WIDTH, "0")}`;
}

/** Match a directory entry name against `<repoBasename>-agent-worktree-####` and return its 1-based index. */
export function parseSlotIndex(repoBasename: string, dirName: string): number | undefined {
	const prefix = `${repoBasename}-agent-worktree-`;
	if (!dirName.startsWith(prefix)) return undefined;
	const rest = dirName.slice(prefix.length);
	if (!/^\d{4,}$/.test(rest)) return undefined;
	const parsed = Number.parseInt(rest, 10);
	return Number.isFinite(parsed) && parsed >= 1 ? parsed : undefined;
}

/** POSIX-safe path helpers (ExecutionEnv paths on POSIX/Windows normalized to `/`). */
function trimTrailingSlash(p: string): string {
	if (p === "/" || p === "") return p;
	return p.replace(/\/+$/, "");
}

function parentDir(p: string): string {
	const clean = trimTrailingSlash(p);
	const idx = clean.lastIndexOf("/");
	if (idx <= 0) return "/";
	return clean.slice(0, idx);
}

function baseName(p: string): string {
	const clean = trimTrailingSlash(p);
	const idx = clean.lastIndexOf("/");
	return idx < 0 ? clean : clean.slice(idx + 1);
}

function joinPath(...parts: readonly string[]): string {
	const out: string[] = [];
	for (const part of parts) {
		if (part === "") continue;
		if (out.length === 0) out.push(trimTrailingSlash(part));
		else out.push(part.replace(/^\/+/, "").replace(/\/+$/, ""));
	}
	const joined = out.join("/");
	return joined === "" ? "/" : joined;
}

/** Run an argv command directly without a shell and capture stdout/stderr + exitCode. */
async function execArgv(
	env: ExecutionEnv,
	argv: readonly string[],
	options: {
		readonly cwd?: string;
		readonly env?: Record<string, string>;
		readonly timeout?: number;
	},
	context: Context,
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
	let stdout = "";
	let stderr = "";
	const res = await env.exec(
		argv,
		{
			cwd: options.cwd,
			env: options.env,
			inheritEnv: true,
			timeout: options.timeout ?? 60_000,
			onOutput: (chunk, _ctx, info) => {
				if (info.stream === "stderr") stderr += chunk;
				else stdout += chunk;
			},
		},
		context,
	);
	if (!res.ok) {
		throw new Error(`Command failed (${argv.join(" ")}): ${res.error.message}`);
	}
	return { exitCode: res.value.exitCode, stdout, stderr };
}

/** Run a git command in `cwd` and return `{ exitCode, stdout, stderr }`. */
async function git(
	env: ExecutionEnv,
	cwd: string,
	args: readonly string[],
	context: Context,
	timeout = 30_000,
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
	return execArgv(env, ["git", "-C", cwd, ...args], { cwd, timeout }, context);
}

/** Run a git command that must succeed, throwing a clear error on non-zero exit. */
async function gitMust(env: ExecutionEnv, cwd: string, args: readonly string[], context: Context): Promise<string> {
	const res = await git(env, cwd, args, context);
	if (res.exitCode !== 0) {
		const detail = (res.stderr || res.stdout).trim();
		throw new Error(`git ${args.join(" ")} failed (exit ${res.exitCode}): ${detail}`);
	}
	return res.stdout.trim();
}

/**
 * Inspect `folder` and resolve its git repository context.
 * - For depth-1 projects (including projects that are themselves linked git worktrees, like `muaddib` inside
 *   `irssi-llmagent`), `mainRepoRoot` is the checkout's own `--show-toplevel`, so the worktree pool and
 *   `.pi/side-agent-*` scripts live beside/inside the project you actually spawned from.
 * - For nested side agents (depth >= 2), callers pass `poolRootOverride = parentRecord.repoRoot` so all nesting
 *   levels share the top-level project's worktree pool and `.pi/side-agent-*` scripts.
 * Returns `null` if `folder` is not inside a git work tree.
 */
export async function resolveRepoContext(
	env: ExecutionEnv,
	folder: string,
	context: Context,
	poolRootOverride?: string,
): Promise<RepoContext | null> {
	const top = await git(env, folder, ["rev-parse", "--show-toplevel"], context);
	if (top.exitCode !== 0) return null;
	const checkoutRoot = trimTrailingSlash(top.stdout.trim());
	if (checkoutRoot === "") return null;

	const head = await git(env, checkoutRoot, ["rev-parse", "HEAD"], context);
	if (head.exitCode !== 0) {
		throw new Error(
			`Cannot create a side-agent worktree in ${checkoutRoot}: repository has no commits yet (HEAD is unborn).`,
		);
	}
	const headCommit = head.stdout.trim();

	const branchRes = await git(env, checkoutRoot, ["rev-parse", "--abbrev-ref", "HEAD"], context);
	const rawBranch = branchRes.exitCode === 0 ? branchRes.stdout.trim() : "";
	const currentBranch = rawBranch === "HEAD" ? "" : rawBranch;

	const canonCheckout = await env.canonicalPath(checkoutRoot, context);
	const resolvedCheckout = canonCheckout.ok ? trimTrailingSlash(canonCheckout.value) : checkoutRoot;

	let mainRepoRoot = poolRootOverride ? trimTrailingSlash(poolRootOverride) : resolvedCheckout;
	const canonMain = await env.canonicalPath(mainRepoRoot, context);
	if (canonMain.ok) mainRepoRoot = trimTrailingSlash(canonMain.value);

	return {
		mainRepoRoot,
		checkoutRoot: resolvedCheckout,
		headCommit,
		currentBranch,
		repoBasename: baseName(mainRepoRoot),
		poolParentDir: parentDir(mainRepoRoot),
	};
}

/** Parsed entry from `git worktree list --porcelain`. */
type PorcelainWorktree = {
	readonly path: string;
	readonly branch: string;
	readonly detached: boolean;
	/** Locked with `git worktree lock` (independent of our own `.pi/active.lock`). */
	readonly gitLocked: boolean;
};

/** Parse `git worktree list --porcelain` output. */
export function parseWorktreePorcelain(output: string): readonly PorcelainWorktree[] {
	const entries: PorcelainWorktree[] = [];
	const blocks = output.split(/\r?\n\r?\n/);
	for (const block of blocks) {
		const lines = block
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		if (lines.length === 0) continue;
		let path = "";
		let branch = "";
		let detached = false;
		let gitLocked = false;
		for (const line of lines) {
			if (line.startsWith("worktree ")) path = trimTrailingSlash(line.slice("worktree ".length).trim());
			else if (line.startsWith("branch ")) {
				const ref = line.slice("branch ".length).trim();
				branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref;
			} else if (line === "detached") {
				detached = true;
			} else if (line === "locked" || line.startsWith("locked ")) {
				gitLocked = true;
			}
		}
		if (path !== "") entries.push({ path, branch, detached, gitLocked });
	}
	return entries;
}

/** List all registered git worktrees for `repoRoot`. */
async function listRegisteredWorktrees(
	env: ExecutionEnv,
	repoRoot: string,
	context: Context,
): Promise<readonly PorcelainWorktree[]> {
	const res = await git(env, repoRoot, ["worktree", "list", "--porcelain"], context);
	if (res.exitCode !== 0) return [];
	return parseWorktreePorcelain(res.stdout);
}

/** List all existing `side-agent/*` branch slugs in `repoRoot`. */
async function listSideAgentBranchIds(
	env: ExecutionEnv,
	repoRoot: string,
	worktrees: readonly PorcelainWorktree[],
	context: Context,
): Promise<Set<string>> {
	const ids = new Set<string>();
	const refs = await git(
		env,
		repoRoot,
		["for-each-ref", "--format=%(refname:short)", `refs/heads/${SIDE_AGENT_BRANCH_PREFIX}`],
		context,
	);
	if (refs.exitCode === 0) {
		for (const line of refs.stdout.split(/\r?\n/)) {
			const trimmed = line.trim();
			if (trimmed.startsWith(SIDE_AGENT_BRANCH_PREFIX)) {
				ids.add(trimmed.slice(SIDE_AGENT_BRANCH_PREFIX.length).toLowerCase());
			}
		}
	}
	for (const wt of worktrees) {
		if (wt.branch.startsWith(SIDE_AGENT_BRANCH_PREFIX)) {
			ids.add(wt.branch.slice(SIDE_AGENT_BRANCH_PREFIX.length).toLowerCase());
		}
	}
	return ids;
}

/** Read and parse `<worktreePath>/.pi/active.lock`, returning `null` if absent or unreadable. */
export async function readActiveLock(
	env: ExecutionEnv,
	worktreePath: string,
	context: Context,
): Promise<ActiveLockPayload | null> {
	const lockPath = joinPath(worktreePath, ACTIVE_LOCK_REL);
	const raw = await env.readTextFile(lockPath, context);
	if (!raw.ok) return null;
	try {
		const parsed = JSON.parse(raw.value) as Partial<ActiveLockPayload>;
		if (typeof parsed !== "object" || parsed === null) return null;
		return {
			agentId: typeof parsed.agentId === "string" ? parsed.agentId : "",
			session: typeof parsed.session === "string" ? parsed.session : "",
			parentSession: typeof parsed.parentSession === "string" ? parsed.parentSession : null,
			parentAgentId: typeof parsed.parentAgentId === "string" ? parsed.parentAgentId : null,
			depth: typeof parsed.depth === "number" ? parsed.depth : 1,
			branch: typeof parsed.branch === "string" ? parsed.branch : "",
			repoRoot: typeof parsed.repoRoot === "string" ? parsed.repoRoot : "",
			parentRepo: typeof parsed.parentRepo === "string" ? parsed.parentRepo : "",
			parentBranch: typeof parsed.parentBranch === "string" ? parsed.parentBranch : "",
			startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
		};
	} catch {
		// Non-JSON or partially written lock file still counts as locked.
		return {
			agentId: "",
			session: "",
			parentSession: null,
			parentAgentId: null,
			depth: 1,
			branch: "",
			repoRoot: "",
			parentRepo: "",
			parentBranch: "",
			startedAt: "",
		};
	}
}

/** Write `<worktreePath>/.pi/active.lock`. */
export async function writeActiveLock(
	env: ExecutionEnv,
	worktreePath: string,
	payload: ActiveLockPayload,
	context: Context,
): Promise<void> {
	const piDir = joinPath(worktreePath, ".pi");
	await env.createDir(piDir, { recursive: true }, context);
	const lockPath = joinPath(worktreePath, ACTIVE_LOCK_REL);
	const res = await env.writeFile(lockPath, `${JSON.stringify(payload, null, 2)}\n`, context);
	if (!res.ok) throw new Error(`Failed to write ${lockPath}: ${res.error.message}`);
}

/**
 * Release `<worktreePath>/.pi/active.lock` only if it belongs to `expectedSession` (or has no recorded session),
 * so an archive event can never delete a lock acquired by a newer session that reused the slot.
 */
export async function releaseWorktreeLock(
	env: ExecutionEnv,
	worktreePath: string,
	expectedSession: SessionId,
	context: Context,
): Promise<boolean> {
	const lockPath = joinPath(worktreePath, ACTIVE_LOCK_REL);
	const existing = await readActiveLock(env, worktreePath, context);
	if (existing === null) return false;
	if (existing.session !== "" && existing.session !== expectedSession) return false;
	const rm = await env.remove(lockPath, { force: true }, context);
	return rm.ok;
}

/** Check whether a worktree has any uncommitted changes (`git status --porcelain`), ignoring `.pi/` runtime files. */
async function isDirtyWorktree(env: ExecutionEnv, worktreePath: string, context: Context): Promise<boolean> {
	const st = await git(env, worktreePath, ["status", "--porcelain", "--", ".", ":!.pi", ":!.pi/**"], context);
	if (st.exitCode !== 0) return true;
	return st.stdout.trim().length > 0;
}

/** Symlink every `.pi/side-agent-*` entry from `mainRepoRoot/.pi/` into `worktreePath/.pi/`. */
export async function replicateSideAgentFiles(
	env: ExecutionEnv,
	mainRepoRoot: string,
	worktreePath: string,
	context: Context,
): Promise<void> {
	const srcPi = joinPath(mainRepoRoot, ".pi");
	const entries = await env.listDir(srcPi, context);
	if (!entries.ok) return;
	const matching = entries.value.filter((entry) => entry.name.startsWith("side-agent-"));
	if (matching.length === 0) return;

	const dstPi = joinPath(worktreePath, ".pi");
	await env.createDir(dstPi, { recursive: true }, context);
	for (const entry of matching) {
		const target = joinPath(srcPi, entry.name);
		const link = joinPath(dstPi, entry.name);
		// Use `ln -sfn` so existing symlinks are safely refreshed without recursing into symlinked directories.
		await execArgv(env, ["ln", "-sfn", target, link], { cwd: worktreePath }, context);
	}
}

/** Candidate slot chosen by the pool scanner. */
type SlotChoice = (
	| { readonly kind: "reuse"; readonly path: string; readonly previousBranch: string }
	| { readonly kind: "create"; readonly path: string }
) & { readonly dirty: readonly string[] };

/**
 * Scan `<poolParentDir>` for `<repoBasename>-agent-worktree-####` slots and choose the first reusable unlocked,
 * clean, non-protected registered worktree, or the lowest unused slot path to create.
 */
async function chooseWorktreeSlot(
	env: ExecutionEnv,
	repo: RepoContext,
	registered: readonly PorcelainWorktree[],
	protectedPaths: ReadonlySet<string>,
	context: Context,
): Promise<SlotChoice> {
	const registeredByPath = new Map<string, PorcelainWorktree>();
	for (const wt of registered) {
		const canon = await env.canonicalPath(wt.path, context);
		const key = trimTrailingSlash(canon.ok ? canon.value : wt.path);
		registeredByPath.set(key, wt);
	}

	const dirRes = await env.listDir(repo.poolParentDir, context);
	if (!dirRes.ok) throw new Error(`Cannot list the worktrees in ${repo.poolParentDir}: ${dirRes.error.message}`);
	const existingIndices = new Map<number, string>();
	for (const entry of dirRes.value) {
		const idx = parseSlotIndex(repo.repoBasename, entry.name);
		if (idx !== undefined) existingIndices.set(idx, joinPath(repo.poolParentDir, entry.name));
	}
	const dirty: string[] = [];

	const sortedIndices = [...existingIndices.keys()].sort((a, b) => a - b);
	for (const idx of sortedIndices) {
		const slotPath = existingIndices.get(idx)!;
		const canon = await env.canonicalPath(slotPath, context);
		const canonSlot = trimTrailingSlash(canon.ok ? canon.value : slotPath);
		if (protectedPaths.has(canonSlot) || protectedPaths.has(slotPath)) continue;

		const lockExists = await env.exists(joinPath(slotPath, ACTIVE_LOCK_REL), context);
		if (lockExists.ok && lockExists.value) continue;

		const wt = registeredByPath.get(canonSlot);
		if (wt !== undefined) {
			// `git worktree lock` only stops prune/move/remove, not our reset + clean, so honor it explicitly.
			if (wt.gitLocked) continue;
			if (await isDirtyWorktree(env, slotPath, context)) {
				dirty.push(canonSlot);
				continue;
			}
			return { kind: "reuse", path: canonSlot, previousBranch: wt.branch, dirty };
		}

		// Directory exists on disk but is not a registered worktree: only reuse if completely empty.
		const contents = await env.listDir(slotPath, context);
		if (contents.ok && contents.value.length === 0) {
			return { kind: "create", path: slotPath, dirty };
		}
	}

	// Pick the lowest unused 1-based slot index.
	let nextIdx = 1;
	while (existingIndices.has(nextIdx)) nextIdx++;
	return { kind: "create", path: joinPath(repo.poolParentDir, slotDirName(repo.repoBasename, nextIdx)), dirty };
}

/**
 * Allocate or reuse a git worktree slot for a new side agent, base it on `repo.headCommit`, check out
 * `side-agent/<agentId>`, prune merged previous side-agent branch on reuse, symlink `.pi/side-agent-*`, and write
 * `.pi/active.lock`.
 */
export async function allocateWorktree(
	env: ExecutionEnv,
	params: {
		readonly repo: RepoContext;
		readonly hint: string;
		readonly existingAgentIds: ReadonlySet<string>;
		readonly protectedWorktreePaths: ReadonlySet<string>;
		readonly session: SessionId;
		readonly parentSession: SessionId | null;
		readonly parentAgentId: string | null;
		readonly depth: number;
		readonly parentBranch: string;
	},
	context: Context,
): Promise<AllocatedWorktree> {
	const { repo } = params;
	const warnings: string[] = [];
	const registered = await listRegisteredWorktrees(env, repo.mainRepoRoot, context);
	const taken = await listSideAgentBranchIds(env, repo.mainRepoRoot, registered, context);
	for (const id of params.existingAgentIds) taken.add(id.toLowerCase());

	const agentId = deduplicateAgentId(params.hint, taken);
	const branch = `${SIDE_AGENT_BRANCH_PREFIX}${agentId}`;

	const slot = await chooseWorktreeSlot(env, repo, registered, params.protectedWorktreePaths, context);
	let worktreePath = slot.path;
	let reused = false;

	if (slot.kind === "reuse") {
		reused = true;
		// Best-effort abort any leftover merge/rebase state.
		await git(env, worktreePath, ["merge", "--abort"], context);
		await git(env, worktreePath, ["rebase", "--abort"], context);
		// Detach first so `reset --hard` never moves an unmerged parked branch ref.
		await gitMust(env, worktreePath, ["checkout", "--detach"], context);
		await gitMust(env, worktreePath, ["reset", "--hard", repo.headCommit], context);
		await gitMust(env, worktreePath, ["clean", "-fd", "-e", ".pi"], context);
		await gitMust(env, worktreePath, ["checkout", "-B", branch, repo.headCommit], context);

		// Safe-prune previous side-agent branch only if fully merged.
		if (slot.previousBranch.startsWith(SIDE_AGENT_BRANCH_PREFIX) && slot.previousBranch !== branch) {
			await git(env, worktreePath, ["branch", "-d", slot.previousBranch], context);
		}
	} else {
		// An existing directory is left to git: it takes an empty one and refuses any other.
		await gitMust(env, repo.mainRepoRoot, ["worktree", "add", "-B", branch, worktreePath, repo.headCommit], context);
		const canon = await env.canonicalPath(worktreePath, context);
		if (canon.ok) worktreePath = trimTrailingSlash(canon.value);
	}

	await replicateSideAgentFiles(env, repo.mainRepoRoot, worktreePath, context);

	// Warn nested agents if project finish script predates PI_SIDE_PARENT_BRANCH support.
	if (params.depth >= 2) {
		const finishScript = await env.readTextFile(joinPath(repo.mainRepoRoot, ".pi/side-agent-finish.sh"), context);
		if (finishScript.ok && !finishScript.value.includes("PI_SIDE_PARENT_BRANCH")) {
			warnings.push(
				"Nested side agent: .pi/side-agent-finish.sh does not reference PI_SIDE_PARENT_BRANCH; re-run @agent-setup to update it.",
			);
		}
	}

	await writeActiveLock(
		env,
		worktreePath,
		{
			agentId,
			session: params.session,
			parentSession: params.parentSession,
			parentAgentId: params.parentAgentId,
			depth: params.depth,
			branch,
			repoRoot: repo.mainRepoRoot,
			parentRepo: repo.checkoutRoot,
			parentBranch: params.parentBranch,
			startedAt: new Date().toISOString(),
		},
		context,
	);

	return {
		agentId,
		branch,
		worktreePath,
		mainRepoRoot: repo.mainRepoRoot,
		parentRepo: repo.checkoutRoot,
		parentBranch: params.parentBranch,
		headCommit: repo.headCommit,
		reused,
		warnings,
		dirty: slot.dirty,
	};
}

/**
 * Execute `<worktreePath>/.pi/side-agent-start.sh` if present and executable.
 * Returns `{ ok: true, output }` when skipped or exited 0, `{ ok: false, output, error }` on failure.
 */
export async function runStartScript(
	env: ExecutionEnv,
	params: {
		readonly mainRepoRoot: string;
		readonly parentRepo: string;
		readonly parentBranch: string;
		readonly worktreePath: string;
		readonly agentId: string;
		readonly depth: number;
	},
	context: Context,
): Promise<{ readonly ok: boolean; readonly output: string; readonly error?: string }> {
	const scriptPath = joinPath(params.worktreePath, ".pi/side-agent-start.sh");
	const exists = await env.exists(scriptPath, context);
	if (!exists.ok || !exists.value) {
		return { ok: true, output: "" };
	}
	const checkExec = await execArgv(env, ["test", "-x", scriptPath], { cwd: params.worktreePath }, context);
	if (checkExec.exitCode !== 0) {
		return { ok: true, output: "" };
	}

	const res = await execArgv(
		env,
		[scriptPath, params.parentRepo, params.worktreePath, params.agentId],
		{
			cwd: params.worktreePath,
			timeout: 300_000,
			env: {
				PI_SIDE_AGENT_ID: params.agentId,
				PI_SIDE_PARENT_REPO: params.parentRepo,
				PI_SIDE_PARENT_BRANCH: params.parentBranch,
				PI_SIDE_AGENTS_ROOT: params.mainRepoRoot,
				PI_SIDE_AGENT_DEPTH: String(params.depth),
			},
		},
		context,
	);
	const output = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
	if (res.exitCode !== 0) {
		return {
			ok: false,
			output,
			error: `.pi/side-agent-start.sh exited with code ${res.exitCode}${output ? `: ${output.slice(-600)}` : ""}`,
		};
	}
	return { ok: true, output };
}

/**
 * Restore a worktree for an unarchived side-agent session:
 * 1. If its original slot still holds `branch` and is unlocked (or locked by this session), resume in place untouched.
 * 2. Else if `branch` exists in git, allocate a free slot and `git checkout <branch>` (no reset).
 * 3. Else (branch was merged & pruned), recreate `branch` from `mainRepoRoot`'s current HEAD in a free slot.
 */
export async function restoreWorktree(
	env: ExecutionEnv,
	params: {
		readonly mainRepoRoot: string;
		readonly originalWorktreePath: string;
		readonly branch: string;
		readonly agentId: string;
		readonly session: SessionId;
		readonly parentSession: SessionId | null;
		readonly parentAgentId: string | null;
		readonly depth: number;
		readonly parentRepo: string;
		readonly parentBranch: string;
		readonly protectedWorktreePaths: ReadonlySet<string>;
	},
	context: Context,
): Promise<RestoredWorktree> {
	const lockPayload: ActiveLockPayload = {
		agentId: params.agentId,
		session: params.session,
		parentSession: params.parentSession,
		parentAgentId: params.parentAgentId,
		depth: params.depth,
		branch: params.branch,
		repoRoot: params.mainRepoRoot,
		parentRepo: params.parentRepo,
		parentBranch: params.parentBranch,
		startedAt: new Date().toISOString(),
	};

	// Check if original slot is still untouched on the same branch.
	const origExists = await env.exists(params.originalWorktreePath, context);
	if (origExists.ok && origExists.value && !params.protectedWorktreePaths.has(params.originalWorktreePath)) {
		const existingLock = await readActiveLock(env, params.originalWorktreePath, context);
		const unlockedOrMine = existingLock === null || existingLock.session === params.session;
		if (unlockedOrMine) {
			const curBranch = await git(env, params.originalWorktreePath, ["rev-parse", "--abbrev-ref", "HEAD"], context);
			if (curBranch.exitCode === 0 && curBranch.stdout.trim() === params.branch) {
				await replicateSideAgentFiles(env, params.mainRepoRoot, params.originalWorktreePath, context);
				await writeActiveLock(env, params.originalWorktreePath, lockPayload, context);
				return { worktreePath: params.originalWorktreePath, branch: params.branch };
			}
		}
	}

	// Need to allocate a free slot (either checking out existing branch or recreating a pruned one).
	const repo = await resolveRepoContext(env, params.mainRepoRoot, context);
	if (repo === null) {
		throw new Error(`Cannot restore side-agent worktree: ${params.mainRepoRoot} is no longer a git repository.`);
	}
	const registered = await listRegisteredWorktrees(env, repo.mainRepoRoot, context);

	// Check if the branch is currently checked out in another registered slot that is unlocked (resume in place there!).
	for (const wt of registered) {
		if (wt.branch === params.branch) {
			if (
				parentDir(wt.path) !== trimTrailingSlash(repo.poolParentDir) ||
				parseSlotIndex(repo.repoBasename, baseName(wt.path)) === undefined
			) {
				throw new Error(`Branch ${params.branch} is checked out in ${wt.path}, which is no side-agent worktree.`);
			}
			const existingLock = await readActiveLock(env, wt.path, context);
			if (existingLock === null || existingLock.session === params.session) {
				await replicateSideAgentFiles(env, repo.mainRepoRoot, wt.path, context);
				await writeActiveLock(env, wt.path, lockPayload, context);
				return {
					worktreePath: wt.path,
					branch: params.branch,
					...(wt.path !== params.originalWorktreePath ? { movedFrom: params.originalWorktreePath } : {}),
				};
			}
			throw new Error(`Branch ${params.branch} is currently locked by another active session in ${wt.path}.`);
		}
	}

	const refExists = await git(
		env,
		repo.mainRepoRoot,
		["show-ref", "--verify", "--quiet", `refs/heads/${params.branch}`],
		context,
	);
	const slot = await chooseWorktreeSlot(env, repo, registered, params.protectedWorktreePaths, context);
	let worktreePath = slot.path;
	let recreatedBranch = false;

	if (refExists.exitCode === 0) {
		if (slot.kind === "reuse") {
			await git(env, worktreePath, ["merge", "--abort"], context);
			await git(env, worktreePath, ["rebase", "--abort"], context);
			await gitMust(env, worktreePath, ["checkout", "--detach"], context);
			await gitMust(env, worktreePath, ["clean", "-fd", "-e", ".pi"], context);
			await gitMust(env, worktreePath, ["checkout", params.branch], context);
		} else {
			await gitMust(env, repo.mainRepoRoot, ["worktree", "add", worktreePath, params.branch], context);
			const canon = await env.canonicalPath(worktreePath, context);
			if (canon.ok) worktreePath = trimTrailingSlash(canon.value);
		}
	} else {
		recreatedBranch = true;
		if (slot.kind === "reuse") {
			await git(env, worktreePath, ["merge", "--abort"], context);
			await git(env, worktreePath, ["rebase", "--abort"], context);
			await gitMust(env, worktreePath, ["checkout", "--detach"], context);
			await gitMust(env, worktreePath, ["reset", "--hard", repo.headCommit], context);
			await gitMust(env, worktreePath, ["clean", "-fd", "-e", ".pi"], context);
			await gitMust(env, worktreePath, ["checkout", "-B", params.branch, repo.headCommit], context);
		} else {
			await gitMust(
				env,
				repo.mainRepoRoot,
				["worktree", "add", "-B", params.branch, worktreePath, repo.headCommit],
				context,
			);
			const canon = await env.canonicalPath(worktreePath, context);
			if (canon.ok) worktreePath = trimTrailingSlash(canon.value);
		}
	}

	await replicateSideAgentFiles(env, repo.mainRepoRoot, worktreePath, context);
	await writeActiveLock(env, worktreePath, lockPayload, context);

	return {
		worktreePath,
		branch: params.branch,
		...(worktreePath !== params.originalWorktreePath ? { movedFrom: params.originalWorktreePath } : {}),
		...(recreatedBranch ? { recreatedBranch: true } : {}),
		dirty: slot.dirty,
	};
}

/** Inspect all `<repoBasename>-agent-worktree-####` slots on disk and identify orphan `.pi/active.lock` files. */
export async function inspectWorktreeLocks(
	env: ExecutionEnv,
	folder: string,
	activeSessionIds: ReadonlySet<string>,
	context: Context,
): Promise<{ readonly repoRoot: string; readonly slots: readonly InspectedSlot[] }> {
	const repo = await resolveRepoContext(env, folder, context);
	if (repo === null) return { repoRoot: folder, slots: [] };

	const registered = await listRegisteredWorktrees(env, repo.mainRepoRoot, context);
	const byPath = new Map<string, PorcelainWorktree>();
	for (const wt of registered) {
		const canon = await env.canonicalPath(wt.path, context);
		byPath.set(trimTrailingSlash(canon.ok ? canon.value : wt.path), wt);
	}

	const dirRes = await env.listDir(repo.poolParentDir, context);
	if (!dirRes.ok) return { repoRoot: repo.mainRepoRoot, slots: [] };

	const found: { readonly index: number; readonly path: string }[] = [];
	for (const entry of dirRes.value) {
		const idx = parseSlotIndex(repo.repoBasename, entry.name);
		if (idx !== undefined) {
			found.push({ index: idx, path: joinPath(repo.poolParentDir, entry.name) });
		}
	}
	found.sort((a, b) => a.index - b.index);

	const slots: InspectedSlot[] = [];
	for (const item of found) {
		const canon = await env.canonicalPath(item.path, context);
		const slotPath = trimTrailingSlash(canon.ok ? canon.value : item.path);
		const wt = byPath.get(slotPath);
		const lock = await readActiveLock(env, slotPath, context);
		const dirty = wt !== undefined ? await isDirtyWorktree(env, slotPath, context) : false;
		const locked = lock !== null;
		const lockSession = lock !== null && lock.session !== "" ? (lock.session as SessionId) : null;
		const orphan = locked && (lockSession === null || !activeSessionIds.has(lockSession));
		slots.push({
			worktreePath: slotPath,
			branch: wt?.branch || lock?.branch || "",
			locked,
			orphan,
			dirty,
			agentId: lock !== null && lock.agentId !== "" ? lock.agentId : null,
			session: lockSession,
			startedAt: lock !== null && lock.startedAt !== "" ? lock.startedAt : null,
		});
	}

	return { repoRoot: repo.mainRepoRoot, slots };
}

/** User-confirmed removal of a `.pi/active.lock` file on a verified worktree slot belonging to `repoFolder`. */
export async function reclaimWorktreeLock(
	env: ExecutionEnv,
	repoFolder: string,
	worktreePath: string,
	context: Context,
): Promise<boolean> {
	const repo = await resolveRepoContext(env, repoFolder, context);
	if (repo === null) throw new Error(`${repoFolder} is not a git repository.`);

	const canonTarget = await env.canonicalPath(worktreePath, context);
	const resolved = trimTrailingSlash(canonTarget.ok ? canonTarget.value : worktreePath);
	const expectedParent = trimTrailingSlash(repo.poolParentDir);
	if (parentDir(resolved) !== expectedParent || parseSlotIndex(repo.repoBasename, baseName(resolved)) === undefined) {
		throw new Error(`Refusing to reclaim lock outside this repository's worktree pool: ${worktreePath}`);
	}
	const lockPath = joinPath(resolved, ACTIVE_LOCK_REL);
	const exists = await env.exists(lockPath, context);
	if (!exists.ok || !exists.value) return false;
	const rm = await env.remove(lockPath, { force: true }, context);
	return rm.ok;
}
