import { describe, expect, it } from "vitest";
import { relatedPosts } from "./related";

const post = (slug: string, topic: string) => ({ slug, topic: { slug: topic } });
const slugs = (posts: { slug: string }[]) => posts.map((p) => p.slug);

describe("relatedPosts", () => {
	it("puts posts on the same topic first, newest first", () => {
		const posts = [post("a", "ai"), post("b", "infra"), post("c", "ai"), post("d", "ai")];
		expect(slugs(relatedPosts(posts[0], posts))).toEqual(["c", "d", "b"]);
	});

	it("tops up with the newest posts on other topics", () => {
		const posts = [post("a", "ai"), post("b", "infra"), post("c", "data"), post("d", "infra")];
		expect(slugs(relatedPosts(posts[0], posts))).toEqual(["b", "c", "d"]);
	});

	it("never suggests the current post", () => {
		const posts = [post("a", "ai"), post("b", "ai")];
		expect(slugs(relatedPosts(posts[1], posts))).toEqual(["a"]);
	});

	it("returns at most the count asked for", () => {
		const posts = ["a", "b", "c", "d", "e"].map((s) => post(s, "ai"));
		expect(relatedPosts(posts[0], posts, 2)).toHaveLength(2);
	});
});
