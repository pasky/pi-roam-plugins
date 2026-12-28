// UI messages for pasky.side-agents.

import { sideAgentsPlugin } from "./plugin.ts";

export const messages = sideAgentsPlugin.messages({
	en: {
		kindTitle: "Side agents",
		toolsNote:
			"Let agents spawn isolated git-worktree side-agent sessions in the same project, inspect their parent/child tree, and wait on children.",
		hiddenLine: "Side agent tools are disabled here; agents below cannot spawn side agents.",
		tickRead: "Read",
		tickUse: "Use side agent tools",
		tickEdit: "Switch side agent tools",
		toolStart: "Start side agents",
		toolStartLine: "Allocate a git worktree and start a new child session in the same project.",
		toolList: "List side agents",
		toolListLine: "Inspect this session's parent, children, branches, and worktrees.",
		toolWaitAny: "Wait on side agents",
		toolWaitAnyLine: "Wait until any of a set of side-agent sessions becomes idle, fails, or stops.",
		toolArchive: "Archive side agents",
		toolArchiveLine: "Archive finished side agents this session spawned, returning their worktrees to the pool.",
		toggleCommand: "Toggle side agent (worktree)",
		togglePill: "Side agent",
		toggleTooltipOn: "Start in an isolated git worktree (Cmd+S / Ctrl+S to toggle)",
		toggleTooltipOff: "Start directly in the project folder (Cmd+S / Ctrl+S to toggle)",
		manageCommand: "Side agents…",
		manageTitle: "Side agents",
		manageEmpty: "No side-agent sessions tracked yet.",
		manageActiveHeading: "Active side agents",
		manageArchivedHeading: "Archived side agents",
		manageOrphansHeading: "Worktree locks",
		manageOpen: "Open",
		manageReclaim: "Reclaim lock",
		manageScanLocks: "Scan worktree locks",
		manageScanning: "Scanning…",
		manageNoOrphans: "No stale or orphan worktree locks found.",
		manageOrphanBadge: "orphan",
		manageActiveBadge: "active",
		manageDirtyBadge: "dirty",
		manageDepthLabel: (depth: number) => `L${depth}`,
		manageClose: "Close",
	},
});
