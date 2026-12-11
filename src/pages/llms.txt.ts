import type { APIRoute } from "astro";
import { TOPICS } from "../data/topics";
import { pageUrl } from "../lib/blog-path";
import { llmsTxt } from "../lib/llms-txt";
import { getPosts } from "../lib/posts";

// Served at /engineering-blog/llms.txt, next to rss.xml and sitemap.xml.
export const GET: APIRoute = async ({ site }) => {
	const posts = (await getPosts()).map((p) => ({ ...p, url: new URL(pageUrl(`/${p.slug}`), site).href }));
	const text = llmsTxt(
		{
			title: "OpenTeams Engineering Blog",
			summary: "Benchmarks, systems deep dives, and hard-won lessons from OpenTeams engineers.",
			topicOrder: TOPICS,
		},
		posts,
	);
	return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
