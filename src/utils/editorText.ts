import type { JSONContent } from '@tiptap/core';
import type { PostDraft } from '../types/admin';
import { revisionPlainText } from './revisionComparison';

type ArticleBody = Pick<PostDraft, 'contentJson' | 'contentHtml'>;

function firstParagraph(node: JSONContent): string {
  if (node.type === 'paragraph') {
    return (node.content ?? []).map(part => part.type === 'hardBreak' ? ' ' : part.text ?? '').join('').trim();
  }
  for (const child of node.content ?? []) {
    const text = firstParagraph(child);
    if (text) return text;
  }
  return '';
}

export function automaticSummary(body: ArticleBody) {
  const paragraph = body.contentJson && firstParagraph(body.contentJson);
  const text = (paragraph || revisionPlainText(body).split('\n')[0]).replace(/\s+/g, ' ').trim();
  const chars = Array.from(text);
  return chars.length > 150 ? chars.slice(0, 149).join('').trimEnd() + '…' : text;
}

export function articleStats(body: ArticleBody) {
  const plain = revisionPlainText(body).replace(/\s+/g, ' ').trim();
  const chars = Array.from(plain).length;
  const words = plain ? plain.split(' ').length : 0;
  return { chars, words, minutes: Math.ceil(Math.max(chars / 500, words / 220)) };
}
