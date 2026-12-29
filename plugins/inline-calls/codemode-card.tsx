// codemode tool call views: inline preview (script + nested calls + output) in the transcript, and full detail in Steps.

import { Collapsible } from "@base-ui/react/collapsible";
import { Button, Text } from "@earendil-works/elanor-react";
import { ExpandLessIcon, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { NestedCall, ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useState } from "react";
import { scriptOf, scriptOutput, shortArgument } from "./codemode-words.ts";
import { callFailed } from "./coding-words.ts";
import { PreviewLines } from "./contract.ts";
import styles from "./inline-block.module.css";
import { InlineCodeBlock } from "./inline-block.tsx";
import { messages } from "./messages.ts";

const NO_CALLS: readonly NestedCall[] = [];

/** As work-times and the steps view write it. */
function formatDuration(ms: number | undefined): string | undefined {
	if (ms === undefined) return undefined;
	if (ms < 1000) return `${Math.round(ms)}ms`;
	if (ms < 10_000) return `${(Math.floor(ms / 100) / 10).toFixed(1)}s`;
	const seconds = Math.floor(ms / 1000);
	const two = (value: number) => String(value).padStart(2, "0");
	if (seconds < 60) return `${seconds}s`;
	if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${two(seconds % 60)}s`;
	return `${Math.floor(seconds / 3600)}h ${two(Math.floor(seconds / 60) % 60)}m`;
}

/** Inline transcript preview for a codemode script call: code, nested calls summary, and output. */
export function CodemodeInlineResult({ call }: { readonly call: ToolCall; readonly inline: boolean }) {
	const [limit] = usePreference(PreviewLines);
	const { t } = useMessages(messages);
	const code = scriptOf(call);
	const calls = call.calls ?? NO_CALLS;
	const failedCount = calls.filter((each) => callFailed(each.status)).length;
	const output = scriptOutput(call);
	const failed = callFailed(call.status);
	const duration = formatDuration(call.durationMs);

	return (
		<div className={styles.card} data-inline-call="codemode">
			{code !== undefined && code.trim() !== "" ? (
				<InlineCodeBlock
					label={t("scriptLabel")}
					meta={duration}
					code={code}
					language="javascript"
					keep="start"
					limit={limit}
				/>
			) : null}
			{calls.length > 0 ? <InlineCallsList calls={calls} failed={failedCount} limit={limit} /> : null}
			{output !== null ? (
				<InlineCodeBlock
					label={failed ? t("errorLabel") : t("outputLabel")}
					code={output.code}
					keep="start"
					limit={limit}
					error={failed}
				/>
			) : null}
			{call.images.length > 0 ? <Text className={styles.note}>{t("imagesNote", call.images.length)}</Text> : null}
		</div>
	);
}

/** Compact inline list of nested tool calls executed inside a script. */
function InlineCallsList({
	calls,
	failed,
	limit,
}: {
	readonly calls: readonly NestedCall[];
	readonly failed: number;
	readonly limit: number;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const cut = calls.length > limit;
	const shown = open || !cut ? calls : calls.slice(0, limit);

	return (
		<section className={styles.section}>
			<span className={styles.head}>
				<span className={styles.label}>{t("scriptCalls", calls.length, failed)}</span>
			</span>
			<div className={styles.callsList} data-inline-script-calls="">
				{shown.map((nested) => (
					<InlineCallItem key={nested.toolCall} call={nested} />
				))}
			</div>
			{cut ? (
				<Button
					className={styles.toggle}
					hierarchy="tertiary"
					density="compact"
					iconEnd={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					{open ? t("showFewerCalls", limit) : t("showAllCalls", calls.length)}
				</Button>
			) : null}
		</section>
	);
}

const InlineCallItem = memo(function InlineCallItem({ call }: { readonly call: NestedCall }) {
	const { t } = useMessages(messages);
	const arg = shortArgument(call);
	const time =
		formatDuration(call.durationMs) ??
		(call.status === "running" || call.status === "pending"
			? t("statusRunning")
			: call.status === "cancelled"
				? t("statusCancelled")
				: undefined);

	return (
		<div className={styles.callItem}>
			<div className={styles.callRow}>
				<span className={styles.callDot} data-status={call.status} aria-hidden="true" />
				<span className={styles.callName}>{call.name}</span>
				{arg !== undefined ? <span className={styles.callArg}>{arg}</span> : null}
				{time !== undefined ? <span className={styles.callTime}>{time}</span> : null}
			</div>
			{call.error !== undefined ? <span className={styles.callError}>{call.error}</span> : null}
		</div>
	);
});

/** Steps pane detail for a codemode script call: expandable nested calls, then full output. */
export function CodemodeDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const calls = call.calls ?? NO_CALLS;
	const failedCount = calls.filter((each) => callFailed(each.status)).length;
	const output = scriptOutput(call);
	const failed = callFailed(call.status);

	return (
		<div className={styles.card} data-inline-script-detail="">
			{calls.length > 0 ? (
				<section className={styles.section}>
					<span className={styles.head}>
						<span className={styles.label}>{t("scriptCalls", calls.length, failedCount)}</span>
					</span>
					<div className={styles.callsList}>
						{calls.map((nested) => (
							<DetailNestedCall key={nested.toolCall} call={nested} />
						))}
					</div>
				</section>
			) : null}
			{output !== null ? (
				<InlineCodeBlock
					label={failed ? t("errorLabel") : t("outputLabel")}
					code={output.code}
					keep="start"
					limit={12}
					error={failed}
				/>
			) : null}
			{call.images.length > 0 ? <Text className={styles.note}>{t("imagesNote", call.images.length)}</Text> : null}
		</div>
	);
}

const DetailNestedCall = memo(function DetailNestedCall({ call }: { readonly call: NestedCall }) {
	const { t } = useMessages(messages);
	const arg = shortArgument(call);
	const time = formatDuration(call.durationMs);
	const argsText =
		call.args.kind === "cut"
			? call.args.text
			: Object.keys(call.args.value).length > 0
				? JSON.stringify(call.args.value, null, 2)
				: undefined;
	const argsLang = call.args.kind === "object" ? "json" : undefined;

	return (
		<Collapsible.Root>
			<Collapsible.Trigger className={styles.nestedTrigger}>
				<span className={styles.callDot} data-status={call.status} aria-hidden="true" />
				<span className={styles.callName}>{call.name}</span>
				{arg !== undefined ? <span className={styles.callArg}>{arg}</span> : null}
				{time !== undefined ? <span className={styles.callTime}>{time}</span> : null}
			</Collapsible.Trigger>
			<Collapsible.Panel className={styles.nestedPanel}>
				{argsText !== undefined ? (
					<InlineCodeBlock label={t("inputLabel")} code={argsText} language={argsLang} keep="start" limit={12} />
				) : null}
				{call.error !== undefined ? (
					<InlineCodeBlock label={t("errorLabel")} code={call.error} keep="start" limit={12} error />
				) : call.output !== undefined && call.output.trimEnd() !== "" ? (
					<InlineCodeBlock label={t("outputLabel")} code={call.output.trimEnd()} keep="start" limit={12} />
				) : (
					<Text className={styles.note}>{t("outputNotKept")}</Text>
				)}
			</Collapsible.Panel>
		</Collapsible.Root>
	);
});
