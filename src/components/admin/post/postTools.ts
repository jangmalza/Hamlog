/** The occasional tools the writing screen opens beside the text, one at a time. */
export type PostTool = 'toc' | 'revisions' | 'cleanup';

export const POST_TOOLS: PostTool[] = ['toc', 'revisions', 'cleanup'];

export const POST_TOOL_LABELS: Record<PostTool, string> = {
  toc: '목차',
  revisions: '리비전',
  cleanup: '이미지 정리'
};
