import { Monitor, Smartphone, Tablet } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const devices = [
  { name: '현재 화면', width: 0, icon: Monitor }, { name: 'PC', width: 1280, icon: Monitor },
  { name: '태블릿', width: 768, icon: Tablet }, { name: '모바일', width: 390, icon: Smartphone }
];

// Give responsive styles and picture sources a real viewport. Only mount the
// same React preview tree, never an HTML string from the document being edited.
function Frame({ width, children }: { width: number; children: ReactNode }) {
  const holder = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const [target, setTarget] = useState<HTMLElement>();
  useLayoutEffect(() => {
    const frame = iframe.current!;
    const container = holder.current!;
    const doc = frame.contentDocument!;
    const syncTheme = () => {
      doc.documentElement.dataset.theme = document.documentElement.dataset.theme;
    };
    syncTheme();
    const theme = new MutationObserver(syncTheme);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const styles = Array.from(document.querySelectorAll('style,link[rel="stylesheet"]'), node => node.cloneNode(true));
    doc.head.replaceChildren(...styles);
    doc.body.style.minHeight = '0';
    doc.body.style.margin = '0';
    doc.documentElement.style.overflow = 'hidden';
    const update = () => {
      const scale = Math.min(1, container.clientWidth / width);
      const height = Math.max(560, Math.ceil(doc.body.getBoundingClientRect().height));
      frame.style.height = height + 'px';
      frame.style.transform = 'scale(' + scale + ')';
      container.style.height = Math.ceil(height * scale) + 'px';
    };
    const observer = new ResizeObserver(update);
    observer.observe(container);
    observer.observe(doc.body);
    setTarget(doc.body);
    return () => { observer.disconnect(); theme.disconnect(); };
  }, [width]);
  return <div ref={holder} className="mx-auto w-full overflow-hidden rounded-lg ring-1 ring-[color:var(--border-strong)]" style={{ maxWidth: width }}>
    <iframe ref={iframe} title={`글 미리보기 ${width}px`} width={width} className="block origin-top-left border-0" />
    {target && createPortal(children, target)}
  </div>;
}

export default function DevicePreview({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(0);
  return <div className="py-3">
    <div className="mb-4 flex flex-wrap items-center justify-center gap-1" role="group" aria-label="미리보기 화면 크기">
      {devices.map(({ name, width: size, icon: Icon }) => <button key={name} type="button" onClick={() => setWidth(size)}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-xs text-[var(--text-muted)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent-strong)]"
        aria-pressed={width === size} title={size ? name + ' ' + size + 'px' : name}>
        {size > 0 && <Icon size={15} aria-hidden="true" />}{name}
      </button>)}
    </div>
    {width ? <Frame key={width} width={width}>{children}</Frame> : children}
  </div>;
}
