// Worker facet for pasky.sequential-file-tools:
// Wraps `read`, `edit`, and `write` with `executionMode: "sequential"` so any assistant
// tool batch containing a file tool runs in order instead of racing (e.g. `bash` creating
// a file followed by `read`, or `edit` followed by `bash` running tests). `bash`-only
// batches remain parallel.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import type { ToolRegistration } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { sequentialFileToolsPlugin } from "./plugin.ts";

/** File tools that force their enclosing assistant tool batch to run sequentially. */
export const SEQUENTIAL_FILE_TOOLS = ["read", "edit", "write"] as const;

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		{
			name: sequentialFileToolsPlugin.name,
			wraps: SEQUENTIAL_FILE_TOOLS.map((tool) => ({
				kind: "tool" as const,
				tool,
				wrap: (base: ToolRegistration) => ({ ...base, executionMode: "sequential" as const }),
			})),
		},
	]);
});
