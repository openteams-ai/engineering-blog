/** One rail entry: the scroll position at which its heading reaches the top
 * of the reading area, and the vertical centre of its link in the list. */
export interface TocMark {
	trigger: number;
	y: number;
}

/**
 * Where the rail's progress line ends (px from the top of the list) and
 * which link is active, for a scroll position. Between two headings the end
 * moves in a straight line from one link to the next, in proportion to the
 * scroll; before the first heading it grows from 0 to the first link.
 * Headings too near the page end for the scroll to reach are spread over
 * the scroll left, so the line reaches the last link at the page bottom.
 */
export function tocProgress(scroll: number, maxScroll: number, marks: TocMark[]): { end: number; active: number } {
	const max = Math.max(0, maxScroll);
	const s = Math.min(Math.max(0, scroll), max);

	// Spread the triggers from the first one the scroll cannot pass before
	// the bottom, evenly over the scroll between the one before it and the bottom.
	const triggers = marks.map((m) => m.trigger);
	const first = triggers.findIndex((t) => t >= max);
	if (first !== -1) {
		const base = first > 0 ? triggers[first - 1] : 0;
		const count = triggers.length - first;
		for (let j = 0; j < count; j++) triggers[first + j] = base + ((max - base) * (j + 1)) / count;
	}

	// The last heading the scroll has reached; -1 is above the first.
	let i = -1;
	while (i + 1 < triggers.length && triggers[i + 1] <= s) i++;
	if (i === triggers.length - 1) return { end: marks[i].y, active: i };

	const fromScroll = i < 0 ? 0 : triggers[i];
	const fromY = i < 0 ? 0 : marks[i].y;
	const span = triggers[i + 1] - fromScroll;
	const t = span > 0 ? (s - fromScroll) / span : 1;
	return { end: fromY + (marks[i + 1].y - fromY) * t, active: Math.max(0, i) };
}
