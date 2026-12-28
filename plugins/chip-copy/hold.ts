// A chip is a draggable button or link, where browsers start no text selection, so its text can't be copied alone.
// A right-click selects the chip instead, before the browser's menu opens: the menu then offers Copy, Ctrl+C works too,
// and Pi Roam's own copy handler (transcript/mention-copy.ts) gives the chip's full path or `@name`.

import { useEffect } from "react";

/** A sent chip as Pi Roam's copy handler finds it. */
const CHIP = "[data-mention-copy]";

/** Selects a right-clicked chip; one inside a selection already is left to it. */
function selectChip(event: MouseEvent): void {
	const chip = event.target instanceof Element ? event.target.closest(CHIP) : null;
	const selection = window.getSelection();
	if (chip === null || selection === null) return;
	if (!selection.isCollapsed && selection.containsNode(chip, true)) return;
	const range = document.createRange();
	// Its contents, not the chip: the copy handler puts back only a selection that ends inside a chip, for the next copy.
	range.selectNodeContents(chip);
	selection.removeAllRanges();
	selection.addRange(range);
}

/** Listens for the page's life. */
export function ChipCopyHold() {
	useEffect(() => {
		document.addEventListener("contextmenu", selectChip, { capture: true });
		return () => document.removeEventListener("contextmenu", selectChip, { capture: true });
	}, []);
	return null;
}
