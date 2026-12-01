import { describe, expect, it } from "vitest";
import { tocProgress } from "./toc-progress";

// Three headings whose triggers are all reachable on a page that scrolls 5000px.
const marks = [
	{ trigger: 1000, y: 10 },
	{ trigger: 2000, y: 50 },
	{ trigger: 3000, y: 90 },
];

describe("tocProgress", () => {
	it("starts at the top of the list with the first link active", () => {
		expect(tocProgress(0, 5000, marks)).toEqual({ end: 0, active: 0 });
	});

	it("grows towards the first link before the first heading is reached", () => {
		expect(tocProgress(500, 5000, marks)).toEqual({ end: 5, active: 0 });
	});

	it("is at the midpoint of two links halfway between their headings", () => {
		expect(tocProgress(1500, 5000, marks)).toEqual({ end: 30, active: 0 });
		expect(tocProgress(2250, 5000, marks)).toEqual({ end: 60, active: 1 });
	});

	it("sits on a link exactly when its heading is reached", () => {
		expect(tocProgress(2000, 5000, marks)).toEqual({ end: 50, active: 1 });
	});

	it("moves both ways with the scroll, a pixel at a time", () => {
		const ends = [1400, 1401, 1402, 1401, 1400].map((s) => tocProgress(s, 5000, marks).end);
		expect(ends[1]).toBeGreaterThan(ends[0]);
		expect(ends[2]).toBeGreaterThan(ends[1]);
		expect(ends[3]).toBe(ends[1]);
		expect(ends[4]).toBe(ends[0]);
	});

	it("stays on the last link past the last heading", () => {
		expect(tocProgress(4000, 5000, marks)).toEqual({ end: 90, active: 2 });
		expect(tocProgress(5000, 5000, marks)).toEqual({ end: 90, active: 2 });
	});

	it("spreads headings the scroll cannot reach over the distance left, ending at the page bottom", () => {
		// The page scrolls 2200px: the last two headings are never reached,
		// so their triggers become 1600 and 2200.
		const short = [
			{ trigger: 1000, y: 10 },
			{ trigger: 2500, y: 50 },
			{ trigger: 2600, y: 90 },
		];
		expect(tocProgress(1300, 2200, short)).toEqual({ end: 30, active: 0 });
		expect(tocProgress(1600, 2200, short)).toEqual({ end: 50, active: 1 });
		expect(tocProgress(1900, 2200, short)).toEqual({ end: 70, active: 1 });
		expect(tocProgress(2200, 2200, short)).toEqual({ end: 90, active: 2 });
	});

	it("spreads every heading when none can be reached", () => {
		const low = [
			{ trigger: 900, y: 10 },
			{ trigger: 950, y: 50 },
		];
		expect(tocProgress(200, 400, low)).toEqual({ end: 10, active: 0 });
		expect(tocProgress(300, 400, low)).toEqual({ end: 30, active: 0 });
		expect(tocProgress(400, 400, low)).toEqual({ end: 50, active: 1 });
	});

	it("still reaches the last link when the last reachable heading sits exactly at the page bottom", () => {
		const atBottom = [
			{ trigger: 1000, y: 10 },
			{ trigger: 2000, y: 50 },
			{ trigger: 2400, y: 90 },
		];
		expect(tocProgress(2000, 2000, atBottom)).toEqual({ end: 90, active: 2 });
		expect(tocProgress(1500, 2000, atBottom).end).toBeLessThan(90);
	});

	it("works with a single pair of headings", () => {
		const pair = [
			{ trigger: 400, y: 12 },
			{ trigger: 1200, y: 44 },
		];
		expect(tocProgress(200, 3000, pair)).toEqual({ end: 6, active: 0 });
		expect(tocProgress(800, 3000, pair)).toEqual({ end: 28, active: 0 });
		expect(tocProgress(1200, 3000, pair)).toEqual({ end: 44, active: 1 });
	});

	it("does not divide by zero when two headings share a trigger", () => {
		const tied = [
			{ trigger: 1000, y: 10 },
			{ trigger: 1000, y: 50 },
			{ trigger: 2000, y: 90 },
		];
		const r = tocProgress(1000, 5000, tied);
		expect(r).toEqual({ end: 50, active: 1 });
		expect(tocProgress(1500, 5000, tied)).toEqual({ end: 70, active: 1 });
	});

	it("keeps the scroll within the page", () => {
		expect(tocProgress(-50, 5000, marks)).toEqual({ end: 0, active: 0 });
		expect(tocProgress(9000, 5000, marks)).toEqual({ end: 90, active: 2 });
	});
});
