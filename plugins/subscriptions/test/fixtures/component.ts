// A real Chromium component page with explicit Chord fixtures for the external services and workers under test.
import { afterEach } from "node:test";
import {
	BACKGROUND_CONTEXT,
	type Context,
	type Contract,
	createHost,
	defineFacet,
	type FacetHost,
	type FollowObserver,
	type Host,
	type HostError,
	type JsonValue,
	type KindName,
	memoryLinkPair,
	type PersonId,
	type PiRoamPrincipal,
	type Preference,
	type Self,
	Server,
	Session,
	type SessionId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type ComponentPage,
	type ComponentPageOptions,
	closePage,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { writePreference } from "./preferences.node.ts";
import { changeScheme } from "./scheme.node.ts";

export type FixtureTree = {
	workspace: WorkspaceId;
	kind: KindName;
	name: string;
	children?: readonly FixtureTree[];
};
type TestSelf = Self<PiRoamPrincipal>;

export function standInValue<T extends JsonValue>(initial: T) {
	let value = initial;
	const observers = new Set<FollowObserver<unknown>>();
	return {
		get value() {
			return value;
		},
		set(next: T) {
			value = next;
			for (const o of observers)
				o.advance({ kind: "value", value, ops: [["r", value]], retired: false }, BACKGROUND_CONTEXT);
		},
		watch(self: TestSelf) {
			return self.follow<T>(async (observer) => {
				observers.add(observer);
				return {
					value,
					detach() {
						observers.delete(observer);
					},
				};
			});
		},
	};
}

export type StandIn = {
	readonly session?: SessionId;
	serve(host: FacetHost<PiRoamPrincipal>): void;
};

export type FixturePageOptions = Omit<ComponentPageOptions, "as"> & {
	readonly as?: { person: PersonId; name: string; owner: boolean };
	readonly tree?: FixtureTree;
	readonly serve?: readonly StandIn[];
	readonly preferences?: readonly (readonly [Preference, JsonValue])[];
};

export type FixturePage = ComponentPage & {
	close(context: Context): Promise<void>;
	readonly behavior: {
		setViewport(viewport: NonNullable<ComponentPageOptions["viewport"]>, scheme: "light" | "dark"): Promise<void>;
	};
};

type FixtureHost = Host<PiRoamPrincipal>;

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => cleanup?.());

export async function fixturePage(
	{ tree, serve = [], as, preferences, ...options }: FixturePageOptions,
	context: Context,
): Promise<FixturePage> {
	const page = await componentPage({ ...options, as: as?.owner ? "owner" : "editor" });
	const who = { person: page.person, name: page.name };
	const setPreference = ({ name, version }: Preference, value: JsonValue) =>
		writePreference(who, name, { version, value });
	const hosts: FixtureHost[] = [];
	let closed = false;
	const failures: HostError[] = [];
	const onError = (err: HostError) => {
		failures.push(err);
	};
	const principal: PiRoamPrincipal = {
		kind: "person",
		person: as?.person ?? page.person,
		name: as?.name ?? page.name,
	};
	async function close(ctx: Context) {
		if (closed) return;
		closed = true;
		cleanup = undefined;
		try {
			await closePage();
		} finally {
			for (const host of hosts.reverse()) await host.close(ctx);
		}
		if (failures.length) throw new Error(`Fixture host: ${JSON.stringify(failures)}`);
	}
	try {
		cleanup = () => close(context);
		for (const [preference, value] of preferences ?? []) await setPreference(preference, value);
		const clients = new Map<string, FixtureHost>();
		for (const session of new Set(serve.map((one) => one.session))) {
			const address = session === undefined ? Server() : Session({ session });
			const provider = createHost<PiRoamPrincipal>({
				address,
				principal: session === undefined ? { kind: "server" } : { kind: "worker", session },
				onError,
			});
			const client = createHost<PiRoamPrincipal>({ onError });
			hosts.push(provider, client);
			const facet = defineFacet((host) => {
				// Register only the contracts this fixture serves, not the entire host kind.
				const recorder = new Proxy(host.serve, {
					apply(target, _receiver, args) {
						clients.set(`${session ?? ""}:${args[0].name}`, client);
						return Reflect.apply(target, host, args);
					},
				});
				for (const one of serve) if (one.session === session) one.serve({ ...host, serve: recorder });
			});
			const { failed } = await provider.load([{ name: "test.services", facet }], context);
			if (failed[0]) throw failed[0].error;
			await client.load([], context);
			const [left, right] = memoryLinkPair();
			provider.accept(left, { principal }, context);
			client.connect(right, { principal: { kind: "server" } }, context);
		}
		const place = new Map<WorkspaceId, WorkspaceId>();
		if (tree) place.set(tree.workspace, page.pi);
		for (const entry of tree?.children ?? []) {
			const actual = await page.things.makeWorkspace({
				workspace: page.team,
				kind: entry.kind,
				name: entry.name,
				input: {},
				by: { kind: "plugin", plugin: ids.plugin("test.services") },
			});
			place.set(entry.workspace, actual);
		}
		for (const method of ["hold", "get"] as const) {
			const original = page.host[method];
			const route = (
				contract: Contract,
				params: { session?: SessionId; workspace?: WorkspaceId },
				...args: unknown[]
			) => {
				const client = clients.get(`${params.session ?? ""}:${contract.name}`) ?? clients.get(`:${contract.name}`);
				if (client) return Reflect.apply(client[method], client, [contract, params, ...args]);
				const actual = contract.name === Workspace.name && params.workspace && place.get(params.workspace);
				return Reflect.apply(original, page.host, [
					contract,
					actual ? { ...params, workspace: actual } : params,
					...args,
				]);
			};
			Object.assign(page.host, { [method]: route });
		}
		return {
			...page,
			close,
			behavior: {
				setViewport: async (viewport, scheme) => {
					await page.setViewport(viewport);
					await changeScheme(scheme);
					await waitFor(() => {
						if (!matchMedia(`(prefers-color-scheme: ${scheme})`).matches)
							throw new Error(`expected ${scheme} colour scheme`);
					});
				},
			},
		};
	} catch (error) {
		await close(context);
		throw error;
	}
}
