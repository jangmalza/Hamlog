import { requestJson } from './client';

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  domain: string;
}

// Goes through requestJson so that Cloudflare Access mode uses /admin/api,
// where Access adds the identity header the preview route requires.
export const fetchLinkPreview = (url: string) =>
  requestJson<LinkPreview>(`/preview?url=${encodeURIComponent(url)}`);
