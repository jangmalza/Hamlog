export interface PostOrder {
  ids: string[];
  pinned: number;
}
export type PostOrders = Record<string, PostOrder | undefined>;
export function orderPosts<T extends { id: string; publishedAt: string }>(posts: T[], order?: PostOrder): T[];
export function categoryScope(id: string): string;
