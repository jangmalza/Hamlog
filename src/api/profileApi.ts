import type { SiteMeta } from '../data/blogData';
import { ApiError, requestJson } from './client';

// Shown when the profile cannot be loaded for editing because the session ended.
export const PROFILE_SIGNED_OUT_MESSAGE = '로그인이 만료되어 소개 정보를 불러오지 못했습니다. 새로고침한 뒤 다시 로그인해 주세요.';

interface ProfileResponse {
  profile: SiteMeta;
  version?: string;
  // 'admin' when the request was signed in and hidden fields are included.
  scope?: 'admin' | 'public';
}

export async function fetchProfile(): Promise<SiteMeta> {
  const data = await requestJson<ProfileResponse>('/profile');
  return data.profile;
}

/**
 * The full profile, for editing. Without a valid session the server sends the
 * reader's copy, which leaves out hidden fields such as the email: saving that
 * copy would erase them, so it counts as an expired session.
 */
export async function fetchAdminProfile(): Promise<ProfileResponse> {
  const data = await requestJson<ProfileResponse>('/profile');
  if (data.scope === 'public') {
    throw new ApiError(401, PROFILE_SIGNED_OUT_MESSAGE);
  }
  return data;
}

export async function updateProfile(profile: SiteMeta, version?: string): Promise<ProfileResponse> {
  return requestJson<ProfileResponse>('/profile', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(version ? { 'If-Match': JSON.stringify(version) } : {})
    },
    body: JSON.stringify(profile)
  });
}
