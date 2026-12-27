// Headless bridge over `pi.providers`' `ModelCommands` token:
// - Preserves `pi.providers.change-model` and `pi.providers.thinking-level` by delegating straight to the public
//   `ModelChoices` and `ThinkingChoices` component tokens (zero UI duplication).
// - Bridges `{ models, value, onChange }` to the sibling `ComposerParts` footer button inside the same container
//   (`StartComposer`, `SessionComposer`, `SubagentPane`), giving instant optimistic model switching everywhere.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { AutoAwesomeIcon, type Command, SmartToyIcon, useCommand } from "@earendil-works/pi-roam/v1/web";
import { ModelChoices, type ModelCommandsProps, ThinkingChoices } from "@earendil-works/pi-roam/v1/web/providers";
import { type RefObject, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { messages } from "./messages.ts";

/** Built-in provider command references (matched by exact id). */
const ChangeModelRef: Command = {
	id: "pi.providers.change-model",
	title: messages.message("changeModel"),
	priority: 1,
	icon: SmartToyIcon,
};

const ThinkingLevelRef: Command = {
	id: "pi.providers.thinking-level",
	title: messages.message("thinkingLevelCommand"),
	searchTerms: [messages.message("modelThinkingLevel")],
	icon: AutoAwesomeIcon,
};

/** Live store shared between a composer's `ModelCommands` and its `slot: "footer"` mode switcher. */
export type ModelBridgeStore = {
	readonly get: () => ModelCommandsProps;
	readonly subscribe: (listener: () => void) => () => void;
	readonly set: (next: ModelCommandsProps) => void;
};

function createStore(initial: ModelCommandsProps): ModelBridgeStore {
	let current = initial;
	const listeners = new Set<() => void>();
	return {
		get: () => current,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		set: (next) => {
			current = next;
			for (const listener of listeners) listener();
		},
	};
}

/** Container DOM element -> live model bridge store. */
const bridgesByHost = new WeakMap<Element, ModelBridgeStore>();
const registryListeners = new Set<() => void>();

function notifyRegistry(): void {
	for (const listener of registryListeners) listener();
}

function registerBridge(host: Element, store: ModelBridgeStore): () => void {
	bridgesByHost.set(host, store);
	notifyRegistry();
	return () => {
		if (bridgesByHost.get(host) === store) {
			bridgesByHost.delete(host);
			notifyRegistry();
		}
	};
}

/** Walk up from `el` to find the nearest container registered by a `ModeModelCommands` instance. */
function findBridgeForElement(el: Element | null): ModelBridgeStore | undefined {
	let node: Element | null = el;
	while (node !== null) {
		const found = bridgesByHost.get(node);
		if (found !== undefined) return found;
		node = node.parentElement;
	}
	return undefined;
}

/** Whether the chosen model shows thinking levels (mirrors `pi.providers`' `levelsShown`). */
function showsThinkingLevels(models: readonly ProviderRows[] | undefined, value: ModelChoice | null): boolean {
	if (value === null) return false;
	if (models === undefined) return true;
	const row = models.find((entry) => entry.provider === value.provider);
	const info = row?.models.find((entry) => entry.model === value.model);
	return info === undefined || info.reasoning;
}

/** Replacement for the headless `ModelCommands` token: keeps Change model… & Thinking level… and bridges state. */
export function ModeModelCommands({ models, value, onChange }: ModelCommandsProps) {
	const props = useMemo<ModelCommandsProps>(() => ({ models, value, onChange }), [models, value, onChange]);
	const [store] = useState(() => createStore(props));
	const spanRef = useRef<HTMLSpanElement>(null);

	useLayoutEffect(() => {
		store.set(props);
	}, [store, props]);

	useLayoutEffect(() => {
		const host = spanRef.current?.parentElement;
		if (host == null) return;
		return registerBridge(host, store);
	}, [store]);

	useCommand(ChangeModelRef, () => ({ page: <BridgedModelsPage store={store} /> }));
	useCommand(
		ThinkingLevelRef,
		showsThinkingLevels(models, value) ? () => ({ page: <BridgedLevelsPage store={store} /> }) : undefined,
	);

	return <span data-pasky-modes-bridge="" hidden ref={spanRef} />;
}

function BridgedModelsPage({ store }: { readonly store: ModelBridgeStore }) {
	const { models, value, onChange } = useSyncExternalStore(store.subscribe, store.get);
	if (models === undefined) return null;
	return <ModelChoices models={models} onPick={onChange} value={value} />;
}

function BridgedLevelsPage({ store }: { readonly store: ModelBridgeStore }) {
	const { models, value, onChange } = useSyncExternalStore(store.subscribe, store.get);
	return <ThinkingChoices models={models} onPick={onChange} value={value} />;
}

/** Subscribe to the sibling `ModeModelCommands` bridge from inside a `ComposerParts` footer component. */
export function useComposerModelBridge(anchorRef: RefObject<HTMLElement | null>): ModelCommandsProps | undefined {
	const [store, setStore] = useState<ModelBridgeStore | undefined>(undefined);

	useLayoutEffect(() => {
		const resolve = () => {
			const next = findBridgeForElement(anchorRef.current);
			setStore((prev) => (prev === next ? prev : next));
		};
		resolve();
		registryListeners.add(resolve);
		return () => {
			registryListeners.delete(resolve);
		};
	}, [anchorRef]);

	const emptySubscribe = useMemo(() => () => () => {}, []);
	const getSnapshot = useMemo(() => (store === undefined ? () => undefined : () => store.get()), [store]);

	return useSyncExternalStore(store === undefined ? emptySubscribe : store.subscribe, getSnapshot);
}
