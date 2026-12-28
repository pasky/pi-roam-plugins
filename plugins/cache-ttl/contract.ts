import { arr, bool, int, obj, oneOf, opt, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { cachePlugin } from "./plugin.ts";

function toggle(name: string) {
	return cachePlugin.preference<"on" | "off">(name, { version: 1, schema: oneOf("on", "off"), default: "on" });
}

export const preferences = {
	countdown: toggle("countdown"),
	cacheMisses: toggle("cache-misses"),
	cacheWarming: toggle("cache-warming"),
	compactionCosts: toggle("compaction-costs"),
	reasoningDrops: toggle("reasoning-drops"),
};

export const NoticeSchema = obj({
	kind: oneOf("cacheMisses", "cacheWarming", "compactionCosts", "reasoningDrops"),
	at: int(),
	text: str(),
});
export type Notice = Static<typeof NoticeSchema>;

/** Passive non-model transcript entry for inline cache/compaction/reasoning notices in chat. */
export const CacheNoticeEntry = cachePlugin.entry<Notice>("notice");

const Status = obj({
	countdown: opt(obj({ expires: int(), approximate: bool() })),
	notices: arr(NoticeSchema),
});
export type Status = Static<typeof Status>;

/** No transcript, prompts or model definitions on the wire. The page ticks locally. */
export const CacheStatus = cachePlugin.remote("status", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { status: Status },
	ticks: { read: { gives: ["status"] } },
});
