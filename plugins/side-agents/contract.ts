// Contract for pasky.side-agents:
// - `SideAgentToolsKind` (`pasky.side-agents.tools`): overrideable AgentTools configuration Thing with per-tool switches
//   (`start`, `send`, `status`, `stop`, `list`, `archive`, `manage`) and server-brokered methods for spawning &
//   coordinating worktree sessions.
// - `SideAgentDirectory`: live directory remote on Server for web UI (sidebar nesting, start-screen per-project toggle,
//   Cmd+K management & orphan-lock cleanup).
// - `SideAgentWorker`: per-session worker remote on Server for reading immutable `<side_agent>` metadata, running
//   auto-provisioning when started from the start screen with the Side agent toggle ON, awaiting slow start scripts,
//   and forwarding child `onRunEnd` reports to the parent session.
// - `SideAgentInspect`: server-only worker remote hosted on each session's worker for bounded transcript-tail inspection
//   (`status`).

import {
	admin,
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	plugin,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AgentTools, ModelChoice, switchSchemas } from "@earendil-works/pi-roam/v1/harness";
import { SAID_MAX, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { sideAgentsPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Maximum nesting depth: 1 = direct child / manual side agent, 2 = grandchild, 3 = great-grandchild (leaf). */
export const MAX_AGENT_DEPTH = 3;

/** Every live session's state, for the sidebar's folded subtrees; in id order, so activity never reorders its pages. */
export const SideAgentSessions = sideAgentsPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [],
});

/** The side-agent tools' switches (each matches its tool name under `pasky__side_agents__tools`). */
export const SIDE_AGENT_SWITCHES = ["start", "send", "status", "stop", "list", "archive"] as const;

const { Tool, Disabled } = switchSchemas(SIDE_AGENT_SWITCHES);

/** Live run state of a side-agent session as reported by `SessionSummary` or archive status. */
export const SideAgentRunState = oneOf("idle", "busy", "failed", "stopped", "archived");

/** Live run state of a side-agent session (see `SideAgentRunState`). */
export type SideAgentRunState = Static<typeof SideAgentRunState>;

const RECORD_FIELDS = {
	session: SessionId,
	agentId: str({ min: 1, max: 120 }),
	parentSession: union([SessionId, nul()]),
	parentAgentId: union([str({ min: 1, max: 120 }), nul()]),
	depth: int({ min: 1, max: MAX_AGENT_DEPTH }),
	workspace: WorkspaceId,
	machine: MachineId,
	repoRoot: str({ min: 1 }),
	parentRepo: str({ min: 1 }),
	parentBranch: str(),
	worktreePath: str({ min: 1 }),
	branch: str({ min: 1 }),
	archived: bool(),
	createdAt: EpochMs,
};

/** The record as the store's first version has it. */
export const SideAgentRecordV1 = obj(RECORD_FIELDS);

/** Persisted record of one side-agent session. */
export const SideAgentRecord = obj({
	...RECORD_FIELDS,
	/** `.pi/side-agent-start.sh` has yet to succeed in the worktree: the session's worker runs it before the next turn. */
	unprepared: opt(bool()),
});

/** Persisted record of one side-agent session (see `SideAgentRecord`). */
export type SideAgentRecord = Static<typeof SideAgentRecord>;

/** A side-agent record enriched with its live session name and run state. */
export const SideAgentInfo = obj({
	session: SessionId,
	name: str(),
	agentId: str(),
	parentSession: union([SessionId, nul()]),
	parentAgentId: union([str(), nul()]),
	depth: int({ min: 1, max: MAX_AGENT_DEPTH }),
	worktreePath: str(),
	branch: str(),
	parentBranch: str(),
	state: SideAgentRunState,
	archived: bool(),
	createdAt: EpochMs,
});

/** A side-agent record enriched with live state (see `SideAgentInfo`). */
export type SideAgentInfo = Static<typeof SideAgentInfo>;

/** Result of `side_agent_start`. */
export const StartResult = obj({
	session: SessionId,
	agentId: str(),
	depth: int({ min: 1, max: MAX_AGENT_DEPTH }),
	worktreePath: str(),
	branch: str(),
	parentBranch: str(),
	warnings: arr(str()),
});

/** Result of `side_agent_start` (see `StartResult`). */
export type StartResult = Static<typeof StartResult>;

/** Result of `side_agent_list`. */
export const ListResult = obj({
	self: union([SideAgentInfo, nul()]),
	parent: union([SideAgentInfo, nul()]),
	children: arr(SideAgentInfo),
	all: arr(SideAgentInfo),
});

/** Result of `side_agent_list` (see `ListResult`). */
export type ListResult = Static<typeof ListResult>;

/** Result of `side_agent_send`. */
export const SendResult = obj({
	session: SessionId,
	agentId: union([str(), nul()]),
	sent: bool(),
});

/** Result of `side_agent_send` (see `SendResult`). */
export type SendResult = Static<typeof SendResult>;

/** One recent transcript/live item returned by `status` (or attached to a failure report). */
export const StatusEvent = obj({
	at: opt(EpochMs),
	kind: str(),
	summary: str(),
});

/** One recent transcript/live item (see `StatusEvent`). */
export type StatusEvent = Static<typeof StatusEvent>;

/** Result of `side_agent_status`. */
export const StatusResult = obj({
	session: SessionId,
	agentId: union([str(), nul()]),
	name: str(),
	branch: union([str(), nul()]),
	worktreePath: union([str(), nul()]),
	state: SideAgentRunState,
	archived: bool(),
	turns: opt(int({ min: 0 })),
	events: arr(StatusEvent),
	workerUnavailable: opt(bool()),
});

/** Result of `side_agent_status` (see `StatusResult`). */
export type StatusResult = Static<typeof StatusResult>;

/** Result of `SideAgentInspect.tail` from a session's worker. */
export const TailResult = obj({
	state: oneOf("idle", "busy", "failed", "stopped"),
	turns: opt(int({ min: 0 })),
	events: arr(StatusEvent),
});

/** Result of `SideAgentInspect.tail` (see `TailResult`). */
export type TailResult = Static<typeof TailResult>;

/** Result of `side_agent_stop`. */
export const StopResult = obj({
	session: SessionId,
	agentId: str(),
	stopped: bool(),
});

/** Result of `side_agent_stop` (see `StopResult`). */
export type StopResult = Static<typeof StopResult>;

/** Child run-end payload sent from worker `onRunEnd` to `SideAgentWorker.reportRunEnd`. */
export const RunEndReport = obj({
	taskId: str({ min: 1 }),
	kind: oneOf("answered", "unanswered"),
	text: opt(str()),
	reason: opt(str()),
	detail: opt(str()),
	events: opt(arr(StatusEvent)),
});

/** Child run-end payload (see `RunEndReport`). */
export type RunEndReport = Static<typeof RunEndReport>;

/** Result of `side_agent_archive`: each requested session is in exactly one of the lists. */
export const ArchiveResult = obj({
	archived: arr(SessionId),
	refused: arr(obj({ session: SessionId, reason: str() })),
});

/** Result of `side_agent_archive` (see `ArchiveResult`). */
export type ArchiveResult = Static<typeof ArchiveResult>;

/** One worktree slot found during lock inspection. */
export const WorktreeSlotInfo = obj({
	worktreePath: str(),
	branch: str(),
	locked: bool(),
	orphan: bool(),
	dirty: bool(),
	agentId: union([str(), nul()]),
	session: union([SessionId, nul()]),
	startedAt: union([str(), nul()]),
});

/** One worktree slot found during lock inspection (see `WorktreeSlotInfo`). */
export type WorktreeSlotInfo = Static<typeof WorktreeSlotInfo>;

/** Result of scanning worktree locks for a repo. */
export const LockScanResult = obj({
	repoRoot: str(),
	slots: arr(WorktreeSlotInfo),
});

/** Result of scanning worktree locks (see `LockScanResult`). */
export type LockScanResult = Static<typeof LockScanResult>;

/** A project whose worktree pool holds free worktrees that cannot be reused because of uncommitted files. */
export const DirtyPool = obj({ workspace: WorkspaceId, worktrees: arr(str()) });

/** A project's unusable worktrees (see `DirtyPool`). */
export type DirtyPool = Static<typeof DirtyPool>;

/**
 * Side agents configuration Thing (`pasky.side-agents.tools`): seeded at Global, overridable per workspace/project.
 * Implements `AgentTools` so it shows under Settings -> Agent tools with per-tool switches.
 */
export const SideAgentToolsKind = sideAgentsPlugin.thing("tools", {
	implements: AgentTools,
	// Version 3 replaced `wait_any` with self-contained `send`, `status`, and `stop` (bump on every member/switch change).
	version: 3,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: Disabled },
	methods: {
		switchTool: method(obj({ tool: Tool, on: bool() }), Disabled),
		/** Spawn a new child side-agent session in an isolated git worktree under the same parent project. */
		start: method(
			obj({
				description: str({ min: 1, max: SAID_MAX }),
				branchHint: str({ min: 1, max: 120 }),
				model: opt(ModelChoice),
			}),
			StartResult,
		),
		/** Send a message to a direct child side agent (by `agentId` or `session`) or `"parent"`. */
		send: method(
			obj({
				target: str({ min: 1, max: 200 }),
				message: str({ min: 1, max: SAID_MAX }),
				steer: opt(bool()),
			}),
			SendResult,
		),
		/** Inspect recent transcript entries and live running state of a direct child or `"parent"`. */
		status: method(
			obj({
				target: str({ min: 1, max: 200 }),
				entries: opt(int({ min: 1, max: 50 })),
			}),
			StatusResult,
		),
		/** Stop the running turn of a direct child side agent (by `agentId` or `session`). */
		stop: method(obj({ target: str({ min: 1, max: 200 }) }), StopResult),
		/** List this session's parent, direct children, and sibling/project side agents with live run states. */
		list: method(obj({}), ListResult),
		/** Archive finished side agents the calling session itself spawned (busy ones and others' are refused). */
		archive: method(obj({ sessions: arr(SessionId) }), ArchiveResult),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "start", "send", "status", "stop", "list", "archive"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled }),
	seed: { name: "Side agents", input: { disabled: [] } },
});

/** Thing ID of a Side agents tools thing. */
export type SideAgentToolsId = IdOf<typeof SideAgentToolsKind>;

/** Schema for a Side agents tools thing ID. */
export const SideAgentToolsId = str<SideAgentToolsId>();

/**
 * Page-facing live directory on the server: streams the active side-agent records (for sidebar nesting & Cmd+K
 * management sheet), persists the per-(person, workspace) "Side agent (worktree)" start-screen toggle, captures
 * optional branch hints from the start composer, and scans/reclaims orphan worktree locks.
 */
export const SideAgentDirectory = sideAgentsPlugin.remote("directory", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		records: arr(SideAgentRecord),
		/** Of each project's last allocation or scan. */
		dirty: arr(DirtyPool),
	},
	methods: {
		getToggle: method(obj({ workspace: WorkspaceId }), obj({ enabled: bool() })),
		setToggle: method(obj({ workspace: WorkspaceId, enabled: bool() }), obj({ enabled: bool() })),
		setPendingHint: method(obj({ workspace: WorkspaceId, hint: str({ max: 500 }) }), nul()),
		inspectLocks: method(obj({ workspace: WorkspaceId }), LockScanResult),
		reclaimLock: method(obj({ workspace: WorkspaceId, worktreePath: str({ min: 1 }) }), obj({ removed: bool() })),
	},
	ticks: {
		use: {
			gives: [
				"records",
				"dirty",
				"getToggle",
				"setToggle",
				"setPendingHint",
				"inspectLocks",
				"reclaimLock",
			] as const,
		},
	},
});

/**
 * Per-session worker remote on the server: admitted strictly for `worker:<session>` (and server).
 * The session's worker calls `place` and `prepare` before the first turn, and again on the message after a failure.
 */
export const SideAgentWorker = sideAgentsPlugin.remote("worker", {
	version: 4,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/**
		 * The session's side-agent record, once it has its worktree: a new one for a session started with the Side agent
		 * toggle on, its own (or another) for a restored one. `null`: no side agent.
		 */
		place: method(
			obj({ location: union([obj({ machine: MachineId, folder: str({ min: 1 }) }), nul()]) }),
			union([SideAgentRecord, nul()]),
		),
		/** Runs `.pi/side-agent-start.sh` unless it succeeded in this worktree already; answers what went wrong. */
		prepare: method(obj({}), obj({ error: opt(str()) })),
		reportRunEnd: method(RunEndReport, obj({ delivered: bool(), permanent: opt(bool()) })),
	},
});

/**
 * Server-only worker remote hosted on each session's worker (`Session({ session })`) for bounded transcript-tail
 * inspection (`status`). Admitted strictly for the server principal.
 */
export const SideAgentInspect = sideAgentsPlugin.remote("inspect", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		tail: method(obj({ entries: opt(int({ min: 1, max: 50 })) }), TailResult),
	},
});

/** Session-summary's model, to name a task: a copy of `SummaryModel` in `plugins/session-summary/contract.ts`. */
export const SummaryModel = plugin("pasky.session-summary").remote("model", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { ask: method(obj({ system: str(), prompt: str() }), str()) },
});
