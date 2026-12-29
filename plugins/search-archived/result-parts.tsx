// What the pages of messages and of archived names draw alike.

import { Button, Marker, SearchDialog, Stack, Text } from "@earendil-works/elanor-react";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandResultContent } from "@earendil-works/pi-roam/v1/web/commands";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";

/** A result: a session's name, `Archived` before it so that a long name never hides it, and what stands below. */
export function ResultContent(props: {
	readonly icon: ReactNode;
	readonly title: string;
	readonly archived: boolean;
	readonly context: readonly string[];
	readonly at: EpochMs;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const title = props.title || t("session");
	const context = props.context.length === 0 ? "" : ` · ${props.context.join(" / ")}`;
	return (
		<CommandResultContent icon={props.icon} timestamp={props.at}>
			<Stack align="stretch" gap="xxSmall">
				<Text render={<Marker.Label />} title={title + context}>
					{props.archived ? (
						<SearchDialog.ResultContext>{`${t("archived")} · `}</SearchDialog.ResultContext>
					) : null}
					{title}
					{context && <SearchDialog.ResultContext>{context}</SearchDialog.ResultContext>}
				</Text>
				{props.children}
			</Stack>
		</CommandResultContent>
	);
}

export function Note({ text }: { readonly text: string }) {
	return <SearchDialog.Message role="status">{text}</SearchDialog.Message>;
}

export function Failed({ text, retry }: { readonly text: string; readonly retry: () => void }) {
	const { t } = useMessages(messages);
	return (
		<SearchDialog.Message role="status">
			{text}
			<Button density="compact" hierarchy="secondary" onClick={retry}>
				{t("retry")}
			</Button>
		</SearchDialog.Message>
	);
}
