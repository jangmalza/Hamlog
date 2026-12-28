// Shared by the public list, its server-rendered HTML and the admin preview.
// Never mutate the source array: search, popularity and series have their own sorts.
export function orderPosts(posts, order) {
  const latest = [...posts].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  if (!order?.ids.length) return latest;

  const remaining = new Map(latest.map(post => [post.id, post]));
  const pinned = [];
  const arranged = [];
  for (const [index, id] of order.ids.entries()) {
    const post = remaining.get(id);
    if (!post) continue;
    (index < order.pinned ? pinned : arranged).push(post);
    remaining.delete(id);
  }
  // Newly published posts belong immediately below the pins.
  return [...pinned, ...remaining.values(), ...arranged];
}

export function categoryScope(id) {
  return 'category:' + id;
}
