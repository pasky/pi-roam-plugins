// Web facet: overrides bash, codemode, edit, and write tool cards to show pi-CLI-style inline previews in the transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { BashDetail, BashInlineResult } from "./bash-card.tsx";
import { CodemodeDetail, CodemodeInlineResult } from "./codemode-card.tsx";
import { CODEMODE_TOOL, codemodeWords } from "./codemode-words.ts";
import { bashWords, editWords, writeWords } from "./coding-words.ts";
import { FilePreviewLines, PreviewLines, WrapLines } from "./contract.ts";
import { EditDetail, EditInlineResult, WriteDetail, WriteInlineResult } from "./file-cards.tsx";
import { FilePreviewLinesPicker, PreviewLinesPicker, WrapLinesPicker } from "./lines-picker.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	// Top-level calls only (`subject === undefined`): settled nested calls inside a script carry `subject` and keep no output.
	toolCard(self, "bash", {
		...bashWords,
		input: () => null,
		hasResult: (call) => call.subject === undefined,
		result: BashInlineResult,
		detail: BashDetail,
	});
	toolCard(self, "edit", {
		...editWords,
		input: () => null,
		hasResult: (call) => call.subject === undefined,
		result: EditInlineResult,
		detail: EditDetail,
	});
	toolCard(self, "write", {
		...writeWords,
		input: () => null,
		hasResult: (call) => call.subject === undefined,
		result: WriteInlineResult,
		detail: WriteDetail,
	});
	toolCard(self, CODEMODE_TOOL, {
		...codemodeWords,
		hasResult: (call) => call.subject === undefined,
		result: CodemodeInlineResult,
		detail: CodemodeDetail,
	});
	preferenceView(self, {
		preference: PreviewLines,
		title: messages.message("prefTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("prefHint"),
		component: PreviewLinesPicker,
	});
	preferenceView(self, {
		preference: FilePreviewLines,
		title: messages.message("prefFileTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("prefFileHint"),
		component: FilePreviewLinesPicker,
	});
	preferenceView(self, {
		preference: WrapLines,
		title: messages.message("prefWrapTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("prefWrapHint"),
		component: WrapLinesPicker,
	});
	self.contribute(Translations, messages.translations);
});
