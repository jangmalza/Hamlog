import { useRef } from 'react';
import type { SiteMeta } from '../types/blog';
import { buildImageVariantUrl } from '../utils/imageUrl';
import PublicNavigation from './PublicNavigation';

interface HomeHeaderProps {
    profile: SiteMeta;
    postCount: number;
    categoryCount: number;
}

export const HomeHeader = ({ profile, postCount, categoryCount }: HomeHeaderProps) => {
    const dialog = useRef<HTMLDialogElement>(null);
    const { name, display, social } = profile;
    const image = buildImageVariantUrl(profile.profileImage, { width: 160, height: 160 });
    const links = display.showSocialLinks ? [
        ['GitHub', social.github], ['LinkedIn', social.linkedin], ['Twitter', social.twitter],
        ['Instagram', social.instagram], ['Threads', social.threads], ['Telegram', social.telegram]
    ] : [];
    const showProfile = () => dialog.current?.showModal();
    const profileLabel = `${name} 프로필 보기`;

    return (
        <header>
            <PublicNavigation profile={profile} compact />
            <div className="home-intro">
                <div className="home-wrap flex min-h-[98px] items-center gap-3 py-4 sm:min-h-[136px] sm:gap-5">
                    {display.showProfileImage && (
                        <button type="button" onClick={showProfile} aria-label={profileLabel} aria-haspopup="dialog"
                            className="grid size-[50px] shrink-0 place-items-center overflow-hidden rounded-full border-2 border-[color:var(--surface)] bg-[var(--accent)] text-xl font-bold text-[var(--on-accent)] sm:size-[76px] sm:border-[3px]">
                            {image ? <img className="size-full object-cover" src={image} alt="" width={76} height={76} />
                                : Array.from(name.trim())[0]}
                        </button>
                    )}
                    <div className="min-w-0">
                        <h1 className="break-keep text-[clamp(16px,4.55vw,29px)] font-bold leading-snug tracking-[-0.035em]">{profile.tagline}</h1>
                        <div className="mt-1 flex flex-wrap items-center gap-x-4 text-[12px] text-[var(--accent-strong)] sm:mt-2 sm:text-[13px]">
                            <button type="button" className="min-h-7 font-bold text-[var(--text)] hover:underline"
                                onClick={showProfile} title={profileLabel} aria-haspopup="dialog">{name}</button>
                            {display.showLocation && profile.location && (
                                <span className="hidden border-x border-[color:var(--border-strong)] px-4 text-[var(--text-muted)] sm:block">{profile.location}</span>
                            )}
                            {links.map(([label, href]) => href && (
                                <a key={label} href={href} target="_blank" rel="noreferrer" className="py-1 hover:underline">{label}</a>
                            ))}
                            {display.showEmail && profile.email && (
                                <a href={`mailto:${profile.email}`} className="py-1 hover:underline">메일</a>
                            )}
                        </div>
                    </div>
                </div>
            </div>
            <dialog ref={dialog} aria-labelledby="profile-heading"
                className="m-auto w-[min(90%,400px)] space-y-3 rounded-xl border border-[color:var(--border)] bg-[var(--surface)] p-6 text-[var(--text)] backdrop:bg-black/40">
                <div className="flex items-center justify-between gap-2">
                    <h2 id="profile-heading" className="text-xl font-bold">{name}</h2>
                    <button type="button" onClick={() => dialog.current?.close()} className="p-2 text-[var(--accent-strong)]">닫기</button>
                </div>
                <p>{[profile.role, display.showLocation && profile.location].filter(Boolean).join(' · ')}</p>
                <p>{profile.description}</p>
                {display.showNow && profile.now && <p>{profile.now}</p>}
                {display.showStack && profile.stack.length > 0 && <p>{profile.stack.join(' · ')}</p>}
                <p className="text-[var(--text-muted)]">글 {postCount}편 · 카테고리 {categoryCount}개</p>
            </dialog>
        </header>
    );
};
