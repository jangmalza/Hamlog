import { Rss } from 'lucide-react';
import type { SiteMeta } from '../types/blog';

interface HomeFooterProps {
    profile: SiteMeta;
    compact?: boolean;
}

export const HomeFooter = ({ profile, compact }: HomeFooterProps) => {
    if (compact) return (
        <footer id="about" className="home-wrap flex flex-wrap items-center justify-between gap-x-4 py-4 text-[13px] text-[var(--text-muted)]">
            <p>© {new Date().getFullYear()} {profile.title}</p>
            <a className="py-2 hover:underline" href="/rss.xml">RSS 구독</a>
        </footer>
    );

    const { display, social } = profile;
    const links = display.showSocialLinks ? [
        ['GitHub', social.github], ['LinkedIn', social.linkedin], ['Twitter', social.twitter],
        ['Instagram', social.instagram], ['Threads', social.threads], ['Telegram', social.telegram]
    ] : [];
    const linkClass = 'inline-flex min-h-11 items-center gap-1.5 underline-offset-4 hover:text-[var(--footer-text)] hover:underline';

    return (
        <footer id="about" className="border-t border-[color:var(--border)] bg-[var(--footer-bg)] text-[var(--footer-text)]">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-1 px-4 py-5 sm:py-7">
                <p className="break-words font-display text-sm font-semibold [overflow-wrap:anywhere]">
                    © {new Date().getFullYear()} {profile.title}
                </p>
                <nav aria-label="연락처 및 구독" className="flex flex-wrap items-center gap-x-5 text-sm text-[var(--footer-muted)]">
                    {links.map(([label, href]) => href && (
                        <a key={label} href={href} target="_blank" rel="noreferrer" className={linkClass}>{label}</a>
                    ))}
                    {display.showEmail && profile.email && <a href={`mailto:${profile.email}`} className={linkClass}>메일</a>}
                    <a href="/rss.xml" className={linkClass}><Rss size={15} aria-hidden="true" />RSS 구독</a>
                </nav>
            </div>
        </footer>
    );
};
