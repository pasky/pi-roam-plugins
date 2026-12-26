// bash tool call views: inline preview right in the transcript, and full terminal detail in Steps.

import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { callFailed, commandErrors, commandOf, FULL_OUTPUT } from "./coding-words.ts";
import { PreviewLines } from "./contract.ts";
import styles from "./inline-block.module.css";
import { InlineCodeBlock } from "./inline-block.tsx";
import { messages } from "./messages.ts";

/** Inline transcript preview for a top-level bash call: `$ command` + last N lines of output. */
export function BashInlineResult({ call }: { readonly call: ToolCall; readonly inline: boolean }) {
	const [limit] = usePreference(PreviewLines);
	return <BashTerminal call={call} limit={limit} showLabel={false} />;
}

/** Steps view detail for bash (opened in Steps pane): `$ command` + last 10 lines of output. */
export function BashDetail({ call }: { readonly call: ToolCall }) {
	return <BashTerminal call={call} limit={10} showLabel />;
}

function BashTerminal({
	call,
	limit,
	showLabel,
}: {
	readonly call: ToolCall;
	readonly limit: number;
	readonly showLabel: boolean;
}) {
	const { t } = useMessages(messages);
	const command = commandOf(call);
	const errors = commandErrors(call);
	const spilled = call.diagnostics.find((each) => each.code === "full_output")?.message.replace(FULL_OUTPUT, "");
	const output = call.output.trimEnd();
	return (
		<div className={styles.card} data-inline-call={showLabel ? undefined : "bash"}>
			<FileLinks session={call.session}>
				<InlineCodeBlock
					label={showLabel ? t("terminal") : undefined}
					code={output}
					keep="end"
					limit={limit}
					linkPaths
					prompt={command}
					error={callFailed(call.status)}
					copy={output === "" ? `$ ${command}` : `$ ${command}\n${output}`}
				/>
				{errors === undefined ? null : (
					<Text className={styles.error} data-inline-bash-error="">
						{errors}
					</Text>
				)}
				{spilled === undefined ? null : (
					<Text className={styles.note} data-inline-bash-spilled="">
						{t("fullOutput", spilled)}
					</Text>
				)}
			</FileLinks>
		</div>
	);
}
