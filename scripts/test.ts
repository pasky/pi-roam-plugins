// The test runner: `npm test`, or `npm test -- <files> [--name <pattern>] [--concurrency <n>]`. Node's own, with what
// Pi Roam's test processes can share made once. Alone, every page test bundles all of Pi Roam's page (1 GB, 25 CPU
// seconds) and every test server builds its 45 plugins again; 23 files at once ran the machine out of memory.
// The shared bundle and caches are those of Pi Roam's own test runner, not public: where an update moved them, the tests
// still run, only slower. The caches stay between runs; Pi Roam uses an entry only while every file it was built from
// has the same hash, and our own plugins are always built anew.

import { globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { parseArgs } from "node:util";

const REGISTER = "@earendil-works/pi-roam/v1/testing/register";
/** What the whole run may take before it says which files to look at: 20 s on a quiet machine, and some for a busy one. */
const SLOW_S = 25;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { name: { type: "string" }, concurrency: { type: "string", default: "12" } },
});

// Not in /tmp: esbuild lists every folder above a file it bundles, and /tmp can hold a hundred thousand entries.
const cache = join(homedir(), ".cache", "pi-roam-plugins-test");
const pages = join(cache, "pages");
const facets = join(cache, "facets");
for (const dir of [pages, facets]) mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const dir of [pages, facets])
	for (const name of readdirSync(dir))
		if ((statSync(join(dir, name), { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) < Date.now() - WEEK_MS)
			rmSync(join(dir, name), { recursive: true, force: true });

const temp = mkdtempSync(join(cache, "run-"));
process.once("exit", () => rmSync(temp, { recursive: true, force: true, maxRetries: 3 }));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(1));
const workers = join(temp, "worker-cache");
mkdirSync(workers, { mode: 0o700 });

// The longest first, by the last run's times, or the run ends waiting for one that began late; a new one before all.
const timesFile = join(cache, "times.json");
const times: Record<string, number> = readTimes();
const timeOf = (file: string) => times[relative(process.cwd(), file)] ?? Number.POSITIVE_INFINITY;
const files = (positionals.length > 0 ? positionals : globSync("plugins/*/test/*.test.{ts,tsx}"))
	.map((file) => resolve(file))
	.sort((a, b) => (timeOf(a) === timeOf(b) ? 0 : timeOf(b) - timeOf(a)));

// The test processes inherit these.
Object.assign(process.env, {
	TMPDIR: temp,
	// Pi Roam keeps the pages beside the "job".
	PI_ROAM_TEST_JOB: join(pages, "job"),
	PI_ROAM_FACET_CACHE: facets,
	PI_ROAM_TEST_WORKER_CACHE: workers,
});
const began = performance.now();
const bundle = await sharedBundle(files.filter((file) => file.endsWith(".tsx")));
if (bundle !== undefined) process.env.PI_ROAM_COMPONENT_BUNDLE = bundle.handed;
const tests = run({
	files,
	concurrency: Number(values.concurrency),
	timeout: 120_000,
	execArgv: [
		"--disable-warning=ExperimentalWarning",
		`--import=${new URL("./test-share.ts", import.meta.url).href}`,
		`--import=${REGISTER}`,
	],
	...(values.name === undefined ? {} : { testNamePatterns: [values.name] }),
});
tests.on("test:fail", () => {
	process.exitCode = 1;
});
tests.on("test:summary", ({ file, duration_ms }) => {
	if (file !== undefined && values.name === undefined) times[relative(process.cwd(), file)] = Math.round(duration_ms);
});
tests.once("end", () => {
	void bundle?.close();
	writeFileSync(timesFile, JSON.stringify(times));
	const seconds = Math.round((performance.now() - began) / 1000);
	if (positionals.length > 0 || values.name !== undefined || seconds <= SLOW_S) return;
	const slowest = [...files].sort((a, b) => timeOf(b) - timeOf(a)).slice(0, 3);
	const each = slowest.map((file) => `  ${Math.round(timeOf(file) / 1000)} s  ${relative(process.cwd(), file)}`);
	process.once("exit", () =>
		console.error(
			`\nSLOW: the tests took ${seconds} s, more than ${SLOW_S}. Look at the slowest files:\n${each.join("\n")}`,
		),
	);
});
tests.compose(spec).pipe(process.stdout);

function readTimes(): Record<string, number> {
	try {
		return JSON.parse(readFileSync(timesFile, "utf8")) as Record<string, number>;
	} catch {
		return {};
	}
}

/** One bundle of Pi Roam's page for all the page tests, served from here; none where Pi Roam has no such thing. */
async function sharedBundle(paths: readonly string[]) {
	if (paths.length < 2) return undefined;
	try {
		const module = new URL("./testing/in-page/bundle.js", import.meta.resolve(REGISTER)).href;
		const { bundleOf } = (await import(module)) as {
			bundleOf(files: readonly string[]): Promise<{
				readonly folder: string;
				readonly origin: string;
				readonly files: ReadonlyMap<string, unknown>;
				close(): Promise<void>;
			}>;
		};
		const { folder, origin, files, close } = await bundleOf(paths);
		const handed = join(temp, "bundle.json");
		writeFileSync(handed, JSON.stringify({ folder, origin, files: [...files] }));
		return { handed, close };
	} catch (error) {
		console.error("No shared page bundle: each page test makes its own, slowly.", error);
		return undefined;
	}
}
