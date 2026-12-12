import { createHash } from 'node:crypto';
import { readProfile, writeProfile } from '../models/profileModel.js';
import { mergeProfile } from '../utils/normalizers/profileNormalizers.js';
import { runWithDataStoreLock } from '../utils/storeLock.js';
import { toPublicProfile } from '../utils/publicProfile.js';

const versionOf = profile => createHash('sha256').update(JSON.stringify(profile)).digest('hex');

export const getProfile = async (req, res) => {
    try {
        const profile = await readProfile();
        // scope tells the admin editor whether hidden fields are included: a
        // reader's copy (an expired session) must not become the saved profile.
        res.json(req.user
            ? { profile, scope: 'admin', version: versionOf(profile) }
            : { profile: toPublicProfile(profile), scope: 'public' });
    } catch (error) {
        console.error('Failed to fetch profile', error);
        res.status(500).json({ message: '프로필을 불러오지 못했습니다.' });
    }
};

export const updateProfile = async (req, res) => {
    try {
        const saved = await runWithDataStoreLock(async () => {
            const profile = await readProfile();
            const expected = req.get('If-Match');
            if (expected && expected !== JSON.stringify(versionOf(profile))) return null;
            const next = mergeProfile(profile, req.body ?? {});
            return writeProfile(next);
        });
        if (!saved) {
            return res.status(412).json({ message: '다른 탭에서 자기소개를 변경했습니다. 현재 입력을 복사한 뒤 되돌리기로 최신 내용을 확인해 주세요.' });
        }
        res.json({ profile: saved, version: versionOf(saved) });
    } catch (error) {
        console.error('Failed to update profile', error);
        res.status(500).json({ message: '프로필 저장에 실패했습니다.' });
    }
};
