// Keep the stored title intact. Omit only a repeated category prefix on the home page.
export function homeTitle(post: { title: string; category?: string }) {
  const prefix = `[${post.category}]`;
  if (!post.category || !post.title.startsWith(prefix)) return post.title;
  return post.title.slice(prefix.length).trimStart() || post.title;
}
