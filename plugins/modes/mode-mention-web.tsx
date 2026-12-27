// `@mode` mention type on the page: autocompletes configured modes and shows model+thinking as hint.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { LayersIcon } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type SourceItem, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect } from "react";
import { ModeMention, type ModeSubject } from "./contract.ts";
import { formatModeModel } from "./logic.ts";
import { messages } from "./messages.ts";
import { useNearestModes } from "./nearest-modes.ts";

const MATCH_MIN = 50;

/** Registers the `@mode` mention type on the page. */
export function modeMentionPage(self: FacetSelf): void {
	mentionType(self, ModeMention, {
		title: messages.message("modeMentionTitle"),
		icon: LayersIcon,
		source: ModeSource,
		describe: () => messages.message("modeMentionDescribe"),
	});
}

function ModeSource({ query, where, scope, purpose, report }: SourceProps<ModeSubject>) {
	const lists = purpose === "insert";
	const nearest = useNearestModes(lists ? scope.workspace : undefined);
	const offered = useSessionModels(
		lists ? scope.workspace : undefined,
		scope.workspace === where.session ? "own" : "new",
	);
	const models = offered.kind === "ready" ? offered.rows : undefined;

	useEffect(() => {
		if (!lists) {
			report({ query, items: [], done: true });
			return;
		}
		if (nearest.kind === "loading") {
			report({ query, items: [], done: false });
			return;
		}
		if (nearest.kind === "failed") {
			report({ query, items: [], done: true, error: nearest.error });
			return;
		}
		const trimmed = query.trim();
		const items: SourceItem<ModeSubject>[] = [];
		for (const [at, entry] of nearest.modes.entries()) {
			const hint = formatModeModel(entry.model, models);
			if (trimmed === "") {
				items.push({
					key: entry.name,
					subject: { name: entry.name },
					label: entry.name,
					hint,
					score: 1 - at / 1_000,
				});
				continue;
			}
			const score = Math.max(rankLabel(trimmed, entry.name), rankLabel(trimmed, `${entry.name} ${hint}`));
			if (score >= MATCH_MIN) {
				items.push({
					key: entry.name,
					subject: { name: entry.name },
					label: entry.name,
					hint,
					score: score - at / 1_000,
				});
			}
		}
		items.sort((a, b) => b.score - a.score);
		report({ query, items, done: true });
	}, [query, lists, nearest, models, report]);

	return null;
}
