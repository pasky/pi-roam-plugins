// Loaded into each test process (`scripts/test.ts`): lets the test servers of an installed Pi Roam keep the page they
// build, as those of its own checkout do. Each server otherwise bundles the whole page again (10 CPU seconds). A release
// leaves it off since its check for sources edited during a run skips `node_modules`; ours don't change under a run, and
// a kept page is used only while every file it was built from still has the same hash. Where Pi Roam's code no longer
// matches, nothing is changed.

import { registerHooks } from "node:module";

/** Pi Roam's module, and the switch in it that a release has off. */
const SWITCHES = [
	["/api/v1/testing/test-server.js", /INSTALLED\s*\?\s*undefined\s*:\s*(?=new PageBuildMemo)/],
	["/api/v1/testing/facet-cache.js", /INSTALLED\s*\|\|\s*(?=process\.env\.PI_ROAM_FACET_CACHE)/],
] as const;

registerHooks({
	load(url, context, next) {
		const loaded = next(url, context);
		const off = SWITCHES.find(([module]) => url.endsWith(module))?.[1];
		if (off === undefined || loaded.source == null) return loaded;
		const source =
			typeof loaded.source === "string" ? loaded.source : new TextDecoder().decode(loaded.source as Uint8Array);
		return { ...loaded, source: source.replace(off, "") };
	},
});
