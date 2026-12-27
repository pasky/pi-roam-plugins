// Global page hold (`SideAgentsPageHold`):
// - Subscribes once to `SideAgentDirectory` (`records`) for the whole page lifetime.
// - Mounts `RailNestingController` for live visual sidebar nesting of child side-agent sessions.
// - Handles the Cmd+K `Side agents…` command, opening a sheet to inspect active/archived side agents, jump to any
//   session, scan project worktree locks, and reclaim orphan `.pi/active.lock` slots.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useCommand,
	useHeld,
	useLinks,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useMemo, useState } from "react";
import { ManageSideAgents } from "./commands.ts";
import { type LockScanResult, SideAgentDirectory, type SideAgentRecord } from "./contract.ts";
import { messages } from "./messages.ts";
import { computeNestedSessionOrder } from "./nesting-order.ts";
import { RailNestingController } from "./rail-nesting.tsx";
import "./side-agents.css";

const DIR_PARAMS = {} as const;
const READ_RECORDS = ["records"] as const;
const EMPTY_RECORDS: readonly SideAgentRecord[] = [];
const SHEET_ID = "pasky.side-agents.manage";

export function SideAgentsPageHold() {
	const hold = useHeld(SideAgentDirectory, DIR_PARAMS, READ_RECORDS);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const records = held?.data.records ?? EMPTY_RECORDS;
	const api = held?.can.use;
	const sheet = useSheet();

	const openSheet = useCallback(() => {
		sheet.open(SHEET_ID);
	}, [sheet]);

	useCommand(ManageSideAgents, api !== undefined ? openSheet : undefined);

	return (
		<>
			<RailNestingController records={records} />
			{sheet.isOpen(SHEET_ID) && held !== undefined && api !== undefined ? (
				<ManageSideAgentsSheet api={api} held={held} onClose={sheet.close} records={records} />
			) : null}
		</>
	);
}

function ManageSideAgentsSheet({
	records,
	held,
	api,
	onClose,
}: {
	readonly records: readonly SideAgentRecord[];
	readonly held: Parameters<typeof useAction>[0];
	readonly api: NonNullable<
		Extract<
			ReturnType<typeof useHeld<typeof SideAgentDirectory, typeof READ_RECORDS>>,
			{ kind: "ready" }
		>["held"]["can"]["use"]
	>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const action = useAction(held);

	const [scans, setScans] = useState<ReadonlyMap<WorkspaceId, LockScanResult>>(() => new Map());
	const [scanning, setScanning] = useState<WorkspaceId | undefined>(undefined);
	const [scanError, setScanError] = useState<string | undefined>(undefined);

	const active = useMemo(() => {
		const live = records.filter((r) => !r.archived);
		const byId = new Map<string, SideAgentRecord>(live.map((r) => [r.session, r]));
		const parents = new Map<string, string | null>(live.map((r) => [r.session, r.parentSession]));
		const ordered = computeNestedSessionOrder(
			live.map((r) => r.session),
			parents,
		);
		return ordered
			.map(({ id, nestLevel }) => {
				const rec = byId.get(id);
				return rec === undefined ? undefined : { rec, nestLevel };
			})
			.filter((x): x is { readonly rec: SideAgentRecord; readonly nestLevel: number } => x !== undefined);
	}, [records]);

	const archived = useMemo(() => records.filter((r) => r.archived), [records]);

	const workspaces = useMemo(() => {
		const seen = new Map<WorkspaceId, string>();
		for (const rec of records) {
			if (!seen.has(rec.workspace)) seen.set(rec.workspace, rec.repoRoot);
		}
		return [...seen.entries()];
	}, [records]);

	const runScan = useCallback(
		async (workspace: WorkspaceId) => {
			setScanning(workspace);
			setScanError(undefined);
			try {
				const res = await action.run((ctx) => api.inspectLocks({ workspace }, ctx));
				if (res.kind === "done") {
					setScans((prev) => new Map(prev).set(workspace, res.value));
				} else if (res.kind === "failed") {
					setScanError(res.error);
				}
			} finally {
				setScanning(undefined);
			}
		},
		[action, api],
	);

	const runReclaim = useCallback(
		async (workspace: WorkspaceId, worktreePath: string) => {
			setScanError(undefined);
			const res = await action.run((ctx) => api.reclaimLock({ workspace, worktreePath }, ctx));
			if (res.kind === "failed") {
				setScanError(res.error);
				return;
			}
			await runScan(workspace);
		},
		[action, api, runScan],
	);

	const openSession = (rec: SideAgentRecord) => {
		onClose();
		links.open({ kind: "workspace", workspace: rec.session });
	};

	return (
		<SheetFrame onClose={onClose} title={t("manageTitle")}>
			<div className="pasky-side-agents-sheet">
				{records.length === 0 ? <p className="pasky-side-agents-empty">{t("manageEmpty")}</p> : null}

				{active.length > 0 ? (
					<div className="pasky-side-agents-section">
						<h4 className="pasky-side-agents-heading">{t("manageActiveHeading")}</h4>
						{active.map(({ rec, nestLevel }) => (
							<div
								className="pasky-side-agents-row"
								key={rec.session}
								style={nestLevel > 0 ? { marginLeft: `${nestLevel * 18}px` } : undefined}
							>
								<div className="pasky-side-agents-row-main">
									<div className="pasky-side-agents-row-title">
										<span>{rec.agentId}</span>
										<span className="pasky-side-agents-badge" data-tone="ok">
											{t("manageDepthLabel", rec.depth)}
										</span>
									</div>
									<div className="pasky-side-agents-row-meta">{rec.branch}</div>
									<div className="pasky-side-agents-row-meta">{rec.worktreePath}</div>
								</div>
								<Button density="compact" hierarchy="secondary" onClick={() => openSession(rec)}>
									{t("manageOpen")}
								</Button>
							</div>
						))}
					</div>
				) : null}

				{archived.length > 0 ? (
					<div className="pasky-side-agents-section">
						<h4 className="pasky-side-agents-heading">{t("manageArchivedHeading")}</h4>
						{archived.map((rec) => (
							<div className="pasky-side-agents-row" key={rec.session}>
								<div className="pasky-side-agents-row-main">
									<div className="pasky-side-agents-row-title">
										<span>{rec.agentId}</span>
										<span className="pasky-side-agents-badge">{t("manageDepthLabel", rec.depth)}</span>
									</div>
									<div className="pasky-side-agents-row-meta">{rec.branch}</div>
									<div className="pasky-side-agents-row-meta">{rec.worktreePath}</div>
								</div>
							</div>
						))}
					</div>
				) : null}

				{workspaces.length > 0 ? (
					<div className="pasky-side-agents-section">
						<h4 className="pasky-side-agents-heading">{t("manageOrphansHeading")}</h4>
						{scanError !== undefined ? <ErrorLine text={scanError} /> : null}
						{workspaces.map(([workspace, repoRoot]) => {
							const scanned = scans.get(workspace);
							const isScanning = scanning === workspace;
							return (
								<div className="pasky-side-agents-section" key={workspace}>
									<div className="pasky-side-agents-row">
										<div className="pasky-side-agents-row-main">
											<div className="pasky-side-agents-row-meta">{repoRoot}</div>
										</div>
										<Button
											density="compact"
											disabled={isScanning}
											hierarchy="secondary"
											onClick={() => void runScan(workspace)}
										>
											{isScanning ? t("manageScanning") : t("manageScanLocks")}
										</Button>
									</div>
									{scanned !== undefined ? (
										scanned.slots.filter((s) => s.locked || s.dirty).length === 0 ? (
											<p className="pasky-side-agents-empty">{t("manageNoOrphans")}</p>
										) : (
											scanned.slots
												.filter((s) => s.locked || s.dirty)
												.map((slot) => (
													<div className="pasky-side-agents-row" key={slot.worktreePath}>
														<div className="pasky-side-agents-row-main">
															<div className="pasky-side-agents-row-title">
																<span>{slot.agentId ?? slot.branch ?? slot.worktreePath}</span>
																{slot.orphan ? (
																	<span className="pasky-side-agents-badge" data-tone="warn">
																		{t("manageOrphanBadge")}
																	</span>
																) : slot.locked ? (
																	<span className="pasky-side-agents-badge" data-tone="ok">
																		{t("manageActiveBadge")}
																	</span>
																) : null}
																{slot.dirty ? (
																	<span className="pasky-side-agents-badge" data-tone="warn">
																		{t("manageDirtyBadge")}
																	</span>
																) : null}
															</div>
															<div className="pasky-side-agents-row-meta">{slot.worktreePath}</div>
														</div>
														{slot.orphan ? (
															<Button
																density="compact"
																hierarchy="secondary"
																onClick={() => void runReclaim(workspace, slot.worktreePath)}
															>
																{t("manageReclaim")}
															</Button>
														) : null}
													</div>
												))
										)
									) : null}
								</div>
							);
						})}
					</div>
				) : null}
			</div>
		</SheetFrame>
	);
}
