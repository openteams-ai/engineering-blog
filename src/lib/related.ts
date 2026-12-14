/** The fields of a post that pick its related posts. */
interface Relatable {
	slug: string;
	topic: { slug: string };
}

/**
 * Posts to suggest after `current`: the newest posts on the same topic,
 * topped up with the newest posts on other topics. `posts` is newest first
 * (as getPosts returns it), and `current` is never suggested.
 */
export function relatedPosts<T extends Relatable>(current: T, posts: T[], count = 3): T[] {
	const others = posts.filter((p) => p.slug !== current.slug);
	const sameTopic = others.filter((p) => p.topic.slug === current.topic.slug);
	const otherTopics = others.filter((p) => p.topic.slug !== current.topic.slug);
	return [...sameTopic, ...otherTopics].slice(0, count);
}
