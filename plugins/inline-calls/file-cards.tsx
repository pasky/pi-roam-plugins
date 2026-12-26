// edit and write tool call views: inline previews (diff / content) in the transcript, and full details in Steps.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { editChanges, errorText, targetOf, writtenContent } from "./coding-words.ts";
import { FilePreviewLines } from "./contract.ts";
import styles from "./inline-block.module.css";
import { InlineCodeBlock } from "./inline-block.tsx";
import { messages } from "./messages.ts";

/** Inline transcript preview for a top-level edit call: syntax-highlighted colorized diff. */
export function EditInlineResult({ call }: { readonly call: ToolCall; readonly inline: boolean }) {
	const [limit] = usePreference(FilePreviewLines);
	return <EditView call={call} limit={limit} showLabel={false} />;
}

/** Steps view detail for edit. */
export function EditDetail({ call }: { readonly call: ToolCall }) {
	return <EditView call={call} limit={25} showLabel />;
}

/** Inline transcript preview for a top-level write call: syntax-highlighted file content. */
export function WriteInlineResult({ call }: { readonly call: ToolCall; readonly inline: boolean }) {
	const [limit] = usePreference(FilePreviewLines);
	return <WriteView call={call} limit={limit} showLabel={false} />;
}

/** Steps view detail for write. */
export function WriteDetail({ call }: { readonly call: ToolCall }) {
	return <WriteView call={call} limit={25} showLabel />;
}

function EditView({
	call,
	limit,
	showLabel,
}: {
	readonly call: ToolCall;
	readonly limit: number;
	readonly showLabel: boolean;
}) {
	const { t } = useMessages(messages);
	const changes = editChanges(call);
	const error = errorText(call);
	if (changes === undefined && error === undefined) return null;
	return (
		<div className={styles.card} data-inline-call={showLabel ? undefined : "edit"}>
			<FileLinks session={call.session}>
				{changes === undefined ? null : (
					<InlineCodeBlock
						label={showLabel ? t("changesLabel") : undefined}
						keep="start"
						limit={limit}
						file={targetOf(call)}
						{...changes}
					/>
				)}
				{error === undefined ? null : (
					<InlineCodeBlock label={t("errorLabel")} code={error} keep="start" limit={limit} linkPaths error />
				)}
			</FileLinks>
		</div>
	);
}

function WriteView({
	call,
	limit,
	showLabel,
}: {
	readonly call: ToolCall;
	readonly limit: number;
	readonly showLabel: boolean;
}) {
	const { t } = useMessages(messages);
	const content = writtenContent(call);
	const error = errorText(call);
	if (content === undefined && error === undefined) return null;
	return (
		<div className={styles.card} data-inline-call={showLabel ? undefined : "write"}>
			<FileLinks session={call.session}>
				{content === undefined ? null : (
					<InlineCodeBlock
						label={showLabel ? t("contentLabel") : undefined}
						keep="start"
						limit={limit}
						{...content}
					/>
				)}
				{error === undefined ? null : (
					<InlineCodeBlock label={t("errorLabel")} code={error} keep="start" limit={limit} linkPaths error />
				)}
			</FileLinks>
		</div>
	);
}
