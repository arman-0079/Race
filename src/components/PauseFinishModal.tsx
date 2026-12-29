import { memo } from 'react';
import { Play, RotateCcw, Home, SlidersHorizontal } from 'lucide-react';
import { getDriftMedal, type HudSnapshot } from '../game/types';

interface PauseFinishModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onOpenSettings: () => void;
}

export const PauseFinishModal = memo(function PauseFinishModal({
  hud,
  onResume,
  onRestart,
  onTitle,
  onOpenSettings,
}: PauseFinishModalProps) {
  const isFinished = hud.phase === 'finished';
  const medal = getDriftMedal(hud.totalScore);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-6"
      style={{ backgroundColor: 'rgba(6, 9, 15, 0.72)' }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-white/15 p-6 flex flex-col gap-5"
        style={{ backgroundColor: 'rgba(12, 16, 24, 0.96)' }}
      >
        <div>
          <div className="text-xs text-white/55 tracking-wide mb-1">
            {isFinished
              ? hud.mode === 'battle'
                ? '1v1 Touge Battle · Time Up'
                : 'Drift Attack · Time Up'
              : 'Paused'}
          </div>
          <h2 className="font-display font-bold text-3xl text-white tracking-wide">
            {isFinished
              ? hud.mode === 'battle'
                ? hud.battleResult === 'win'
                  ? 'Victory'
                  : hud.battleResult === 'lose'
                    ? 'Defeat'
                    : 'Draw'
                : medal.label
              : 'Touge Paused'}
          </h2>
          {isFinished && (
            <div
              className="text-sm mt-1"
              style={{
                color:
                  hud.mode === 'battle'
                    ? hud.battleResult === 'win'
                      ? '#34d399'
                      : hud.battleResult === 'lose'
                        ? '#f87171'
                        : '#fbbf24'
                    : medal.color,
              }}
            >
              Final Score: <span className="font-mono-num font-bold">{hud.totalScore.toLocaleString()}</span> pts
              {hud.mode === 'battle' && (
                <span className="text-white/65 ml-2">
                  vs Rival <span className="font-mono-num font-bold text-red-400">{hud.rivalScore.toLocaleString()}</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="px-3 py-2.5 rounded-lg border border-white/10 bg-white/4">
            <div className="text-[11px] text-white/50">{hud.mode === 'battle' ? 'You' : 'Score'}</div>
            <div className="font-mono-num font-bold text-lg text-white">
              {hud.totalScore.toLocaleString()}
            </div>
          </div>
          {hud.mode === 'battle' ? (
            <div className="px-3 py-2.5 rounded-lg border border-red-500/25 bg-red-500/10">
              <div className="text-[11px] text-red-300/80">Rival AI</div>
              <div className="font-mono-num font-bold text-lg text-red-300">
                {hud.rivalScore.toLocaleString()}
              </div>
            </div>
          ) : (
            <div className="px-3 py-2.5 rounded-lg border border-white/10 bg-white/4">
              <div className="text-[11px] text-white/50">Best Combo</div>
              <div className="font-mono-num font-bold text-lg text-amber-400">
                {hud.longestDriftScore.toLocaleString()}
              </div>
            </div>
          )}
          <div className="px-3 py-2.5 rounded-lg border border-white/10 bg-white/4">
            <div className="text-[11px] text-white/50">Max Angle</div>
            <div className="font-mono-num font-bold text-lg text-white">
              {hud.maxDriftAngle}°
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {!isFinished && (
            <button
              onClick={onResume}
              className="flex items-center justify-center gap-2 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0b0e14] font-display font-bold tracking-wider transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Resume Drift
            </button>
          )}
          <button
            onClick={onRestart}
            className={`flex items-center justify-center gap-2 py-3 rounded-lg font-display font-bold tracking-wider transition-colors cursor-pointer ${
              isFinished
                ? 'bg-amber-500 hover:bg-amber-400 text-[#0b0e14]'
                : 'border border-white/18 text-white hover:border-white/40 bg-white/5'
            }`}
          >
            <RotateCcw className="w-4 h-4" />
            {isFinished ? 'Run Again' : 'Restart Run'}
          </button>
          <button
            onClick={onOpenSettings}
            className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-white/12 text-white/80 hover:text-amber-300 hover:border-amber-400/50 text-sm transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
            Graphics Settings
          </button>
          <button
            onClick={onTitle}
            className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-white/12 text-white/75 hover:text-white hover:border-white/30 text-sm transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" />
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
});
