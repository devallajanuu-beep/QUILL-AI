import { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact
            ? 'px-3.5 py-2 text-xs text-[#1D4ED8] bg-white border border-slate-300 hover:border-[#1D4ED8]'
            : 'px-4 py-2 text-sm text-[#0F172A] bg-white border border-slate-300 hover:border-[#1D4ED8] hover:text-[#1D4ED8]'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            compact
              ? 'px-3.5 py-2 text-xs text-[#1D4ED8] bg-white border border-slate-300 hover:border-[#1D4ED8]'
              : 'px-4 py-2 text-sm text-[#0F172A] bg-white border border-slate-300 hover:border-[#1D4ED8] hover:text-[#1D4ED8]'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          Add to Home Screen
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4 mb-3">
                <h3 className="font-display text-lg font-semibold text-[#0F172A]">
                  Install QuillMark on iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close installation guide"
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="space-y-3 text-sm text-[#475569] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-medium text-[#1D4ED8] mt-0.5">1.</span>
                  <span>
                    Tap the <Share className="inline w-4 h-4 mx-0.5 text-[#1D4ED8]" />{' '}
                    <strong className="font-semibold text-[#0F172A]">Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-medium text-[#1D4ED8] mt-0.5">2.</span>
                  <span>
                    Scroll down and tap{' '}
                    <strong className="font-semibold text-[#0F172A]">Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-lg bg-[#1D4ED8] text-white text-sm font-medium hover:bg-[#1E40AF] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-4 right-4 md:right-auto z-50 flex items-center gap-2.5 rounded-lg bg-[#0F172A] text-white px-4 py-2.5 text-xs font-medium shadow-lg"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>Offline mode — cached pages remain available. Reconnect for AI and cloud sync.</span>
    </div>
  );
}
