// Web contract for `pasky.subscriptions`: exports the session `sidePart` token so other parts can open it.

import { bool } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

const subscriptionsWeb = plugin("pasky.subscriptions");

/** The session-area Subscriptions split/tab pane (`~side/pasky.subscriptions.pane`). */
export const SubscriptionsPane = subscriptionsWeb.sidePart<undefined>("pane");

/**
 * Whether the person folded the active account, by part (`rail`, `pane`): the next active account stays folded too.
 * Stored, so neither a reload of the page or the plugin nor a lost connection unfolds it.
 */
export const ActiveFolded = subscriptionsWeb.pageSlot<boolean>("active-folded", {
	initial: false,
	stored: { version: 1, schema: bool() },
});
