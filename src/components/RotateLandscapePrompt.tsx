import { memo } from 'react';
import { Maximize2, Smartphone } from 'lucide-react';

interface RotateLandscapePromptProps {
  onEnterFullscreen: () => void;
  onDismiss: () => void;
}

export const RotateLandscapePrompt = memo(function RotateLandscapePrompt({
  onEnterFullscreen,
  onDismiss,
}: RotateLandscapePromptProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-5 safe-pad"
      style={{ backgroundColor: 'rgba(6, 9, 15, 0.94)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Rotate device to landscape"
    >
      <div
        className="w-full max-w-xs rounded-2xl border border-amber-500/35 p-6 text-center shadow-2xl"
        style={{ backgroundColor: '#0b0f17' }}
      >
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <Smartphone className="h-9 w-9 animate-[rotatePhone_2.2s_ease-in-out_infinite]" />
        </div>

        <h2 className="font-display text-xl font-bold tracking-wide text-white mb-1.5">
          Rotate for Landscape
        </h2>
        <p className="text-xs text-white/65 leading-relaxed mb-5">
          TOUGE plays best in fullscreen landscape mode for wider road vision and smoother thumb controls.
        </p>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onEnterFullscreen}
            className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0b0e14] font-display font-bold text-sm tracking-wide transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
            Fullscreen &amp; Landscape
          </button>

          <button
            type="button"
            onClick={onDismiss}
            className="w-full min-h-[40px] rounded-xl border border-white/15 hover:border-white/30 text-white/75 hover:text-white text-xs font-medium transition-colors cursor-pointer"
            style={{ backgroundColor: 'rgba(255, 255, 255, 0.04)' }}
          >
            Play Anyway
          </button>
        </div>
      </div>
    </div>
  );
});
