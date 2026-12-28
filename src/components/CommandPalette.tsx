import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  ClipboardCheck,
  CreditCard,
  Globe,
  Maximize2,
  Minimize2,
  MousePointer2,
  PenLine,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { NavTab } from '../types';

export interface CommandItem {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  icon: typeof Search;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
  extraCommands?: CommandItem[];
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  extraCommands = [],
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const baseCommands = useMemo<CommandItem[]>(
    () => [
      {
        id: 'nav-autopilot',
        label: 'Open Auto-Pilot (75% Chrome / 25% QuillMark)',
        group: 'Navigation',
        shortcut: 'G P',
        icon: MousePointer2,
        action: () => onNavigate('autopilot'),
      },
      {
        id: 'nav-automate',
        label: 'Open Automate Workbench',
        group: 'Navigation',
        shortcut: 'G A',
        icon: PenLine,
        action: () => onNavigate('automate'),
      },
      {
        id: 'nav-studio',
        label: 'Open AI Studio (Chat, Compare & Canvas)',
        group: 'Navigation',
        shortcut: 'G S',
        icon: SlidersHorizontal,
        action: () => onNavigate('studio'),
      },
      {
        id: 'nav-library',
        label: 'Open Saved Library',
        group: 'Navigation',
        shortcut: 'G L',
        icon: BookMarked,
        action: () => onNavigate('library'),
      },
      {
        id: 'nav-quiz',
        label: 'Take Practice Quiz',
        group: 'Navigation',
        shortcut: 'G Q',
        icon: ClipboardCheck,
        action: () => onNavigate('quiz'),
      },
      {
        id: 'nav-pricing',
        label: 'View Plans & Pricing',
        group: 'Navigation',
        icon: CreditCard,
        action: () => onNavigate('pricing'),
      },
    ],
    [onNavigate]
  );

  const allCommands = useMemo(
    () => [...extraCommands, ...baseCommands],
    [extraCommands, baseCommands]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allCommands;
    return allCommands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)
    );
  }, [allCommands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) =>
          filtered.length ? (i - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIdx]) {
        e.preventDefault();
        filtered[activeIdx].action();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-[#0F172A]/40 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-[#64748B] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a screen, Chrome layout, or action..."
            className="flex-1 bg-transparent text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 text-[#64748B] hover:text-[#0F172A] rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto py-2">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-[#64748B]">
              No matching commands found.
            </p>
          ) : (
            filtered.map((cmd, idx) => {
              const Icon = cmd.icon;
              const selected = idx === activeIdx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    cmd.action();
                    onClose();
                  }}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'text-[#334155] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <span className="font-medium block truncate">{cmd.label}</span>
                      <span className="text-[11px] text-[#64748B]">{cmd.group}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {cmd.shortcut && (
                      <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                        {cmd.shortcut}
                      </span>
                    )}
                    <ArrowRight className="w-3.5 h-3.5 opacity-60" />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-between text-[11px] text-[#64748B]">
          <span>Use ↑↓ arrows and Enter to run</span>
          <span className="font-mono">Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>
  );
}

export { Globe, Maximize2, Minimize2, Play };
