import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import DOMPurify from 'dompurify';
import { markdownToEditorHtml } from './markdownPaste';

export function exportMarkdown(html: string) {
  const converter = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  converter.use(gfm);
  converter.addRule('math', {
    filter: node => node.getAttribute('data-type') === 'math',
    replacement: (_, node) => '$$' + (node as HTMLElement).dataset.latex + '$$'
  });
  // Keep structured blocks as HTML so that editing surrounding Markdown
  // doesn't flatten their children or erase captions.
  converter.addRule('richBlock', {
    filter: node => node.matches('figure, div[data-type="columns"], div.image-gallery'),
    replacement: (_, node) => '\n\n' + (node as HTMLElement).outerHTML + '\n\n'
  });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const embed of doc.querySelectorAll('link-card, iframe')) {
    const link = doc.createElement('a');
    const url = embed.getAttribute('url') || embed.getAttribute('src') || '';
    link.setAttribute('href', url);
    link.textContent = embed.getAttribute('title') || url;
    const paragraph = doc.createElement('p');
    paragraph.append(link);
    embed.replaceWith(paragraph);
  }
  return converter.turndown(doc.body);
}

export function importMarkdown(text: string) {
  if (!text.trim()) throw new Error('마크다운 내용을 입력하세요.');
  if (text.length > 200_000) throw new Error('마크다운은 20만 자까지 변환할 수 있습니다.');
  const html = markdownToEditorHtml(text, true);
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'video', 'audio'],
    FORBID_ATTR: ['style']
  });
}
