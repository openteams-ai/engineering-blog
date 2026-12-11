// The blog's llms.txt (https://llmstxt.org): a markdown index of every post
// that LLM tools can read in one request. Posts are grouped by topic, each a
// link with its meta description.

/** The fields of a post that llms.txt lists. */
export interface LlmsPost {
	title: string;
	url: string;
	excerpt: string;
	topic: { slug: string; label: string };
}

interface LlmsSite {
	title: string;
	summary: string;
	/** Topic slugs in the order their sections appear. */
	topicOrder: readonly string[];
}

// A ] in a title would end the link text early.
const linkText = (text: string) => text.replace(/([[\]])/g, "\\$1");
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** llms.txt for `posts`, which are newest first; empty topics are left out. */
export function llmsTxt(site: LlmsSite, posts: LlmsPost[]): string {
	const sections = site.topicOrder.flatMap((slug) => {
		const inTopic = posts.filter((p) => p.topic.slug === slug);
		if (!inTopic.length) return [];
		const items = inTopic.map((p) => {
			const note = oneLine(p.excerpt);
			return `- [${linkText(oneLine(p.title))}](${p.url})${note ? `: ${note}` : ""}`;
		});
		return [`## ${inTopic[0].topic.label}\n\n${items.join("\n")}`];
	});
	return [`# ${site.title}`, `> ${site.summary}`, ...sections].join("\n\n") + "\n";
}
