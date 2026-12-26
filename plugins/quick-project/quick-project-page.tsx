// The Quick new project… command (`QuickNewProject`), its global page hold (`QuickProjectHold`), and its Cmd+K page
// (`QuickProjectPage`): pick or type a folder path on any online machine, auto-name the project from the folder's
// basename, inherit nearest session defaults, create the project under Global, and open it immediately.

import {
	appendedPath,
	type Context,
	type FolderPath,
	mayMake,
	PI_WORKSPACE,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Project, type ProjectInput } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files, type FilesReach } from "@earendil-works/pi-roam/v1/files";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	AddIcon,
	type Command,
	type CommandResult,
	ComputerIcon,
	ErrorLine,
	FolderIcon,
	FolderOpenIcon,
	HomeIcon,
	type PlainAccess,
	useAction,
	useCommand,
	useHeld,
	useLinks,
	useMessages,
	useMessageText,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandGroup,
	CommandItem,
	useCommandMenuChip,
	useCommandMenuInput,
	useCommandMenuQuery,
} from "@earendil-works/pi-roam/v1/web/commands";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { continuedQuery, type PathAsk, pathAsk, projectNameFromPath, spokenFolder } from "./path-query.ts";
import { quickProjectPlugin } from "./plugin.ts";

/** Quick new project…: creates a project directly from a folder path in the command menu. */
export const QuickNewProject: Command = {
	id: quickProjectPlugin.id("quick-new-project"),
	title: messages.message("quickNewProject"),
	icon: FolderIcon,
};

/** What the hold reads of Global: its real workspace id (`PI_WORKSPACE` is a stand-in `""`) and what may be made there. */
const GLOBAL_READ = ["info", "makes"] as const;

/** A create request sent from the command menu page to the persistent page hold. */
type CreateTarget = {
	readonly machine: MachineId;
	readonly folder: FolderPath;
	readonly fallbackName: string;
};

/**
 * Page-level handler for Quick new project…: resolves Global's real workspace id, then mounts `QuickProjectReady`.
 */
export function QuickProjectHold() {
	const global = useWorkspace(PI_WORKSPACE, GLOBAL_READ);
	if (global.kind !== "ready") return null;
	return <QuickProjectReady held={global.held} workspace={global.held.data.info.workspace} />;
}

/**
 * Registers the command once Global's real workspace id is known, and stays mounted after the command menu closes so
 * project creation and navigation complete reliably.
 */
function QuickProjectReady({
	workspace,
	held,
}: {
	readonly workspace: WorkspaceId;
	readonly held: Extract<ReturnType<typeof useWorkspace<typeof GLOBAL_READ>>, { kind: "ready" }>["held"];
}) {
	const nearest = useNearestDefaults(workspace);
	const links = useLinks();
	const make = held.can.make;
	const action = useAction(held);
	const offered = make !== undefined && mayMake(held.data.makes, Project);
	const modelRef = useRef<ModelChoice | null | undefined>(undefined);
	modelRef.current = nearest.kind === "ready" ? nearest.defaults?.model : undefined;
	const createRef = useRef<(target: CreateTarget) => CommandResult>(() => undefined);
	createRef.current = (target) => {
		if (make === undefined) return undefined;
		return action.run(async (ctx) => {
			const name = projectNameFromPath(target.folder, target.fallbackName);
			const model = modelRef.current;
			const input: ProjectInput = {
				folder: target.folder,
				machine: target.machine,
				...(model === undefined ? {} : { model }),
			};
			const created = await make.makeWorkspace({ kind: Project.name, name, input }, ctx);
			links.open({ kind: "workspace", workspace: created.workspace });
			return created.workspace;
		});
	};
	useCommand(
		QuickNewProject,
		offered
			? () => ({ page: <QuickProjectPage onCreate={(target) => createRef.current(target)} workspace={workspace} /> })
			: undefined,
	);
	return null;
}

/** A machine row as `useMachines` answers it. */
type MachineRow = Extract<ReturnType<typeof useMachines>, { kind: "ready" }>["rows"][number];

/** Which machine the page shows: the default, one picked explicitly, or choosing from the list. */
type Shown =
	| { readonly kind: "default" }
	| { readonly kind: "picked"; readonly machine: MachineId }
	| { readonly kind: "choosing" };

/** The command menu page for Quick new project…. */
function QuickProjectPage({
	workspace,
	onCreate,
}: {
	readonly workspace: WorkspaceId;
	readonly onCreate: (target: CreateTarget) => CommandResult;
}) {
	const device = useThisDevice(workspace);
	const machinesHold = useMachines(workspace);
	const machines = machinesHold.kind === "ready" ? machinesHold.rows : undefined;
	const [shown, setShown] = useState<Shown>({ kind: "default" });
	const input = useCommandMenuInput();
	// This device first, then the other machines the person may use.
	const rows = useMemo(() => {
		const usable = (machines ?? []).filter((row) => row.access === "use");
		return [...usable.filter((row) => row.machine === device), ...usable.filter((row) => row.machine !== device)];
	}, [machines, device]);
	const pickable = (machine: MachineId | undefined) =>
		rows.find((row) => row.machine === machine && row.status !== "unavailable");
	const machine =
		shown.kind === "choosing"
			? undefined
			: shown.kind === "picked"
				? pickable(shown.machine)
				: (pickable(device) ?? rows.find((row) => row.status !== "unavailable"));
	useCommandMenuChip(
		machine === undefined ? undefined : { label: machine.name, onRemove: () => setShown({ kind: "choosing" }) },
	);
	if (machinesHold.kind === "failed" || machinesHold.kind === "unavailable")
		return (
			<CommandGroup title={messages.message("machineHeading")}>
				<ErrorLine text={machinesHold.kind === "failed" ? machinesHold.error : machinesHold.why} />
			</CommandGroup>
		);
	if (machines === undefined) return null;
	const choose = (row: MachineRow) => () => {
		setShown({ kind: "picked", machine: row.machine });
		input.setQuery("");
	};
	if (machine === undefined) return <Machines choose={choose} kind="choosing" rows={rows} />;
	return (
		<>
			<ProjectFolders machine={machine} onCreate={onCreate} workspace={workspace} />
			<Machines choose={choose} kind="others" rows={rows.filter((row) => row !== machine)} />
		</>
	);
}

/** An offline machine's continue: none (shown, never picked). */
const NOTHING = () => {};

/** Machines matching the query (when choosing a machine or listing other machines below folders). */
function Machines({
	rows,
	kind,
	choose,
}: {
	readonly rows: readonly MachineRow[];
	readonly kind: "choosing" | "others";
	readonly choose: (row: MachineRow) => () => void;
}) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const words = pathAsk(query, undefined).kind === "search" ? query : "";
	const matching = rows.filter((row) => rankLabel(words, row.name) > 0);
	if (words === "" && query.trim() !== "") return null;
	if (kind === "others" && matching.length === 0) return null;
	const online = rows.some((row) => row.status !== "unavailable");
	return (
		<CommandGroup title={messages.message(kind === "others" ? "otherMachines" : "machineHeading")}>
			{kind === "choosing" && !online ? <ErrorLine text={t("noMachine")} /> : null}
			{matching.map((row) =>
				row.status === "unavailable" ? (
					<CommandItem
						hint={t("machineOffline")}
						icon={ComputerIcon}
						key={row.machine}
						onContinue={NOTHING}
						title={row.name}
					/>
				) : (
					<CommandItem icon={ComputerIcon} key={row.machine} onContinue={choose(row)} title={row.name} />
				),
			)}
		</CommandGroup>
	);
}

/** What the page reads of `Files` for completion, search, and folder creation. */
const FILES_READ = ["access"] as const;

/** What the page reads of `Files` for the machine's home folder. */
const READ_HOME = ["home"] as const;

/** Folder listing, path completion, search, and immediate project creation on `machine`. */
function ProjectFolders({
	workspace,
	machine,
	onCreate,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineRow;
	readonly onCreate: (target: CreateTarget) => CommandResult;
}) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const input = useCommandMenuInput();
	const at = machine.machine;
	const home = useHome(workspace, at);
	const homeFolder = home.kind === "known" ? home.home : undefined;
	const filesHold = useHeld(Files, { workspace, machine: at }, FILES_READ);
	const files = filesHold.kind === "ready" ? filesHold.held.plain : undefined;
	const access = filesHold.kind === "ready" ? filesHold.held.data.access : undefined;
	const refused =
		filesHold.kind === "failed" ? filesHold.error : filesHold.kind === "unavailable" ? filesHold.why : undefined;
	const action = useAction(filesHold.kind === "ready" ? filesHold.held : undefined);
	const ask = pathAsk(query, homeFolder);
	const { found, stale, shown } = useFound(files, access, ask, homeFolder, query.trim(), action.overlap);
	const fallbackName = t("fallbackProjectName");
	const title = messages.message("folderOnMachine", machine.name);
	const goInto = (folder: string) => () => input.setQuery(continuedQuery(folder, homeFolder));
	const said = (folder: string) => spokenFolder(folder, homeFolder);
	const nameOf = (folder: string) => projectNameFromPath(folder, fallbackName);
	// Place (or create) the folder on the machine first, then create and open the project.
	const placeAndCreate = (place: (calls: FilesCalls, ctx: Context) => Promise<FolderPath>) => async () => {
		if (files === undefined) return;
		const placed = await action.overlap((ctx) => place(files, ctx));
		if (placed.kind !== "done") return placed;
		return onCreate({ machine: at, folder: placed.value, fallbackName });
	};
	const createAt = (path: string) => placeAndCreate((calls, ctx) => calls.folder({ path }, ctx));
	const makeFolderAndCreate = (path: string) => placeAndCreate((calls, ctx) => calls.makeFolder({ path }, ctx));

	if (refused !== undefined)
		return (
			<CommandGroup title={title}>
				<ErrorLine text={refused} />
			</CommandGroup>
		);

	if (shown.path !== undefined) {
		const { path } = shown;
		const spoken = said(path);
		const folders = (found?.kind === "found" ? found.folders : NO_PATHS).map((folder) => (
			<CommandItem
				disabled={stale}
				hint={t("projectNamed", nameOf(folder))}
				icon={FolderIcon}
				key={folder}
				onContinue={goInto(folder)}
				onPick={createAt(folder)}
				title={said(folder)}
			/>
		));
		// Put Create folder & project last so Enter on a partial prefix matches an existing subfolder first.
		const making = found?.kind === "found" ? found.making : 0;
		return (
			<CommandGroup title={title}>
				{found !== undefined && making === 0 ? (
					<CommandItem
						disabled={stale}
						hint={spoken}
						icon={FolderIcon}
						key={path}
						onContinue={goInto(path)}
						onPick={createAt(path)}
						title={t("createProject", nameOf(path))}
					/>
				) : null}
				{folders}
				{making > 0 ? (
					<CommandItem
						disabled={stale}
						hint={making > 1 ? t("newFolders", spoken, making) : spoken}
						icon={AddIcon}
						key={path}
						onContinue={goInto(path)}
						onPick={makeFolderAndCreate(path)}
						title={t("createFolderProject", nameOf(path))}
					/>
				) : null}
				<ErrorLine text={found?.kind === "failed" ? found.error : undefined} />
			</CommandGroup>
		);
	}

	const words = ask.kind === "search" ? ask.words : "";
	const searched = found?.kind === "found" ? found.folders : NO_PATHS;
	return (
		<CommandGroup title={title}>
			{ask.kind === "empty" && homeFolder !== undefined ? (
				<CommandItem icon={FolderOpenIcon} onContinue={goInto(homeFolder)} title={t("browse")} />
			) : null}
			{searched.map((folder) => (
				<CommandItem
					disabled={stale}
					hint={t("projectNamed", nameOf(folder))}
					icon={FolderIcon}
					key={folder}
					onContinue={goInto(folder)}
					onPick={createAt(folder)}
					title={said(folder)}
				/>
			))}
			{rankLabel(words, t("home")) === 0 ? null : (
				<CommandItem
					hint={home.kind === "known" ? home.home : home.kind === "failed" ? home.error : t("connecting")}
					icon={HomeIcon}
					{...(homeFolder === undefined
						? { onContinue: NOTHING }
						: { onContinue: goInto(homeFolder), onPick: createAt(homeFolder) })}
					title={t("home")}
				/>
			)}
			<ErrorLine text={found?.kind === "failed" ? found.error : undefined} />
		</CommandGroup>
	);
}

/** This device's machine where `workspace` is, once its row is known. */
function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	return devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
}

/** A machine's home folder state. */
type Home =
	| { readonly kind: "asking" }
	| { readonly kind: "known"; readonly home: FolderPath }
	| { readonly kind: "failed"; readonly error: string | undefined };

const ASKING: Home = { kind: "asking" };

/** Reads `machine`'s home folder from `Files`. */
function useHome(workspace: WorkspaceId, machine: MachineId): Home {
	const hold = useHeld(Files, { workspace, machine }, READ_HOME);
	const text = useMessageText();
	const read = hold.kind === "ready" ? hold.held.data.home : undefined;
	const known = read?.kind === "found" ? read.home : undefined;
	const refused =
		hold.kind === "failed"
			? hold.error
			: hold.kind === "unavailable"
				? hold.why
				: read?.kind === "failed"
					? read.message === undefined
						? read.details
						: text(read.message)
					: undefined;
	const failed = hold.kind === "failed" || hold.kind === "unavailable" || read?.kind === "failed";
	return useMemo((): Home => {
		if (failed) return { kind: "failed", error: refused };
		return known === undefined ? ASKING : { kind: "known", home: known };
	}, [failed, refused, known]);
}

const NO_PATHS: readonly string[] = [];

/** What a search or completion found for one query. */
type Found =
	| { readonly kind: "found"; readonly folders: readonly string[]; readonly making: number }
	| { readonly kind: "failed"; readonly error: string };

/** The `Files` methods the page calls. */
type FilesCalls = Pick<PlainAccess<typeof Files>, "search" | "complete" | "folder" | "makeFolder" | "nearestFolder">;

/** Short typing pause before firing a search or completion call. */
const PAUSE_MS = 10;

/** Runs debounced, abortable folder search or path completion against `Files`. */
function useFound(
	files: FilesCalls | undefined,
	access: FilesReach | undefined,
	ask: PathAsk,
	base: string | undefined,
	query: string,
	overlap: ReturnType<typeof useAction>["overlap"],
) {
	const { kind } = ask;
	const folder = ask.kind === "path" ? ask.folder : undefined;
	const prefix = ask.kind === "path" ? ask.prefix : undefined;
	const path = ask.kind === "path" ? ask.path : undefined;
	const scope = useMemo(() => ({ files, access, base, kind, folder }), [files, access, base, kind, folder]);
	const request = useMemo(() => ({ scope, query, prefix, path }), [scope, query, prefix, path]);
	const [last, setLast] = useState<{ readonly request: typeof request; readonly answer: Found }>();
	useLayoutEffect(() => {
		const { scope, query, prefix, path } = request;
		const { files, access, base, kind, folder } = scope;
		if (files === undefined || kind === "empty" || kind === "waiting") return;
		const abort = new AbortController();
		const timer = setTimeout(async () => {
			const result = await overlap(async (context) => {
				const signalled = withAbortSignal(abort.signal, context);
				if (kind === "search" && base !== undefined) {
					const searched = await files.search({ folder: base, query, only: "folders" }, signalled);
					const folders = searched.files.flatMap(({ path }) => appendedPath(base, path) ?? []);
					return { kind: "found", folders, making: 0 } as const;
				}
				if (folder === undefined || prefix === undefined || path === undefined)
					return { kind: "found", folders: NO_PATHS, making: 0 } as const;
				const maker = access?.kind === "use" ? files : undefined;
				const [completed, making] = await Promise.all([
					files.complete({ folder, prefix }, signalled).then(
						(value) => ({ kind: "done", value }) as const,
						(error: unknown) => ({ kind: "failed", error }) as const,
					),
					maker?.nearestFolder({ path }, signalled).then(
						({ missing }) => missing.length,
						() => 0,
					) ?? 0,
				]);
				if (completed.kind === "failed" && making === 0) throw completed.error;
				const folders =
					completed.kind === "failed"
						? NO_PATHS
						: completed.value.entries.flatMap((entry) =>
								entry.kind === "directory" ? (appendedPath(completed.value.folder, entry.name) ?? []) : [],
							);
				return { kind: "found", folders, making } as const;
			});
			if (abort.signal.aborted) return;
			setLast({ request, answer: result.kind === "done" ? result.value : { kind: "failed", error: result.error } });
		}, PAUSE_MS);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [request, overlap]);
	if (last?.request.scope === scope && (last.request === request || last.answer.kind === "found"))
		return { found: last.answer, stale: last.request !== request, shown: last.request };
	return { found: undefined, stale: false, shown: request };
}
