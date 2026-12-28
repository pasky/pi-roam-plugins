// The model provider of the screenshots: Pi Roam's scripted test provider, copied beside this file with its two models
// renamed and given prices, a context window and a prompt cache, so nothing in a picture says "faux".

import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

/** What starts a scripted answer that finds the prompt cache cold. */
export const COLD = "(cold)";

/** The copy's directory (gitignored). No leading dot: Pi Roam silently skips such a folder. */
export const DEMO_PROVIDER = fileURLToPath(new URL("./demo-provider/", import.meta.url));

/** Writes the copy. Fails when Pi Roam's provider changed so that a replacement no longer applies. */
export async function writeDemoProvider(): Promise<void> {
	await rm(DEMO_PROVIDER, { recursive: true, force: true });
	await cp(TEST_MODEL_PROVIDER, DEMO_PROVIDER, { recursive: true });
	await replace("contract.ts", [
		['["faux-1", "faux-thinking"]', '["claude-opus-5-6", "gpt-6.3-astra"]'],
		['reasoning: id === "faux-thinking"', "reasoning: true,\n\tpromptCache: { short: 300, long: 3600 }"],
		[
			"cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },\n\tcontextWindow: 128_000",
			"cost: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },\n\tcontextWindow: 1_000_000",
		],
	]);
	await replace("worker.ts", [
		[
			'faux.setResponses([answerOf(script[Math.min(answered, script.length - 1)] ?? "ok")]);',
			`const next = script[Math.min(answered, script.length - 1)] ?? "ok";
			const cold = next.startsWith("${COLD}");
			faux.setResponses([answerOf(cold ? next.slice(${COLD.length}) : next)]);
			if (cold) return faux.provider.streamSimple(model, context, { ...options, cacheRetention: "none" });`,
		],
	]);
}

async function replace(file: string, changes: readonly (readonly [string, string])[]): Promise<void> {
	const path = join(DEMO_PROVIDER, file);
	let text = await readFile(path, "utf8");
	for (const [from, to] of changes) {
		if (!text.includes(from)) throw new Error(`${file} of the test model provider no longer has: ${from}`);
		text = text.replace(from, () => to);
	}
	await writeFile(path, text);
}
