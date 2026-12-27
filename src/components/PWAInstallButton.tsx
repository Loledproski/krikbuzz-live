import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 rounded-lg border border-[#263244] bg-[#111827] hover:bg-[#162032] text-xs font-semibold text-[#D1D5DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-[#10B981]" />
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
          className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 rounded-lg border border-[#263244] bg-[#111827] hover:bg-[#162032] text-xs font-semibold text-[#D1D5DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#10B981]" />
          Install App
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#111827] p-6 border border-[#263244] shadow-xl text-white">
              <h3 className="text-base font-bold text-white">Install on iPhone or iPad</h3>
              <p className="mt-2 text-sm text-[#9CA3AF] leading-relaxed">
                Tap the <strong className="text-white">Share</strong> icon in Safari, then choose <strong className="text-white">Add to Home Screen</strong> for instant live scores and offline scorecard access.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[40px] rounded-lg bg-[#10B981] text-[#052E1E] text-sm font-bold cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
