import { describe, expect, it } from "vitest";
import { llmsTxt, type LlmsPost } from "./llms-txt";

const SITE = { title: "Blog", summary: "Posts by engineers.", topicOrder: ["ai", "infra", "data"] };
const AI = { slug: "ai", label: "AI" };
const INFRA = { slug: "infra", label: "Infra" };

const post = (title: string, topic = AI, excerpt = "About it."): LlmsPost => ({
	title,
	url: `https://example.com/${title.toLowerCase()}/`,
	excerpt,
	topic,
});

describe("llmsTxt", () => {
	it("starts with the title and summary, then one section per topic", () => {
		const text = llmsTxt(SITE, [post("One", INFRA), post("Two", AI)]);
		expect(text).toBe(
			"# Blog\n\n> Posts by engineers.\n\n" +
				"## AI\n\n- [Two](https://example.com/two/): About it.\n\n" +
				"## Infra\n\n- [One](https://example.com/one/): About it.\n",
		);
	});

	it("keeps posts in the order given within a topic", () => {
		const text = llmsTxt(SITE, [post("New"), post("Old")]);
		expect(text.indexOf("[New]")).toBeLessThan(text.indexOf("[Old]"));
	});

	it("leaves out topics with no posts", () => {
		expect(llmsTxt(SITE, [post("One")])).not.toContain("## Infra");
	});

	it("escapes brackets in titles and puts each post on one line", () => {
		const text = llmsTxt(SITE, [post("Use [x]", AI, "Line one.\nLine two.")]);
		expect(text).toContain("- [Use \\[x\\]](https://example.com/use [x]/): Line one. Line two.");
	});

	it("drops the colon when a post has no description", () => {
		expect(llmsTxt(SITE, [post("One", AI, "")])).toContain("- [One](https://example.com/one/)\n");
	});
});
