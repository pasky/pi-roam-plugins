// Refuses sleeps in tests (`npm run check`, and before each commit: `.githooks/pre-commit`): a fixed wait is too short on
// a busy machine and too long on any other. Steps of a polling loop are fine, up to 50 ms. What really has to outwait a
// clock says so on the line above: `// real time: <why>`.

import { globSync, readFileSync } from "node:fs";

const STEP_MS = 50;
const SLEEP = /new Promise(?:<\w+>)?\(\s*\(?(\w+)\)?\s*=>\s*(?:\{\s*)?(?:void )?setTimeout\(\s*\1\s*,\s*([^)]+?)\s*\)/g;

const found = globSync("plugins/*/test/**/*.{ts,tsx}").flatMap((file) => {
	const source = readFileSync(file, "utf8");
	const lines = source.split("\n");
	return [...source.matchAll(SLEEP)].flatMap(({ index, 2: ms }) => {
		const line = source.slice(0, index).split("\n").length;
		// Anything but a number (a constant, a sum) counts as long.
		const short = Number(ms!.replaceAll("_", "")) <= STEP_MS;
		const why = lines.slice(Math.max(0, line - 2), line).some((text) => /\/\/ real time: \S/.test(text));
		return short || why ? [] : [`${file}:${line}: ${lines[line - 1]!.trim()}`];
	});
});
if (found.length > 0) {
	console.error(`Sleeps in tests:\n  ${found.join("\n  ")}
Wait for what you are waiting for instead: browser.wait(…), waitFor(…), until(…), some frames, or a loop in steps of up to
${STEP_MS} ms. For a timer of the code under test, let the test fire it (plugins/keep-warm/test/page.test.ts does).
If real time has to pass, say why on the line above: // real time: <why>`);
	process.exitCode = 1;
}
