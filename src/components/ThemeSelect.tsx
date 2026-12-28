import { useId } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

const options = [
  { value: 'system', label: '기기 설정', Icon: Monitor },
  { value: 'light', label: '라이트', Icon: Sun },
  { value: 'dark', label: '다크', Icon: Moon }
] as const;

export default function ThemeSelect({ textOnly = false }: { textOnly?: boolean }) {
  const { preference, setPreference } = useTheme();
  const name = useId();

  return (
    <div
      role="radiogroup"
      aria-label="화면 테마"
      className="inline-flex shrink-0"
    >
      {options.map(({ value, label, Icon }) => (
        <label key={value} className={`relative inline-flex cursor-pointer items-center ${textOnly ? 'min-h-11 sm:min-h-8' : ''}`} title={label}>
          <input
            type="radio"
            name={name}
            value={value}
            checked={preference === value}
            onChange={() => setPreference(value)}
            aria-label={textOnly && value === 'system' ? '자동 (기기 설정)' : label}
            className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none inline-flex items-center justify-center rounded-md text-[var(--text-muted)] transition-colors peer-hover:text-[var(--text)] peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-[var(--accent)] ${textOnly
              ? 'min-h-8 min-w-11 px-2 text-[12px] peer-checked:bg-[var(--accent-soft)] peer-checked:font-bold peer-checked:text-[var(--accent-strong)]'
              : 'min-h-11 w-11 peer-checked:bg-[var(--surface-muted)] peer-checked:text-[var(--text)] sm:min-h-9 sm:w-9'}`}
          >
            {textOnly ? (value === 'system' ? '자동' : label) : <Icon size={16} />}
          </span>
        </label>
      ))}
    </div>
  );
}
