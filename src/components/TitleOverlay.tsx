import { memo } from 'react';
import { Maximize2, Minimize2, Play, Sliders, SlidersHorizontal } from 'lucide-react';
import {
  CAR_SPECS,
  type CarId,
  type GameMode,
  type GraphicsQuality,
  type TimeOfDay,
  type WeatherMode,
} from '../game/types';

interface TitleOverlayProps {
  selectedCar: CarId;
  selectedMode: GameMode;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  graphicsQuality: GraphicsQuality;
  isFullscreen: boolean;
  bestScoreFree: number;
  bestScoreAttack: number;
  bestScoreBattle: number;
  onSelectCar: (car: CarId) => void;
  onSelectMode: (mode: GameMode) => void;
  onSelectTime: (tod: TimeOfDay) => void;
  onSelectWeather: (w: WeatherMode) => void;
  onSelectQuality: (q: GraphicsQuality) => void;
  onStart: () => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
}

export const TitleOverlay = memo(function TitleOverlay({
  selectedCar,
  selectedMode,
  timeOfDay,
  weather,
  graphicsQuality,
  isFullscreen,
  bestScoreFree,
  bestScoreAttack,
  bestScoreBattle,
  onSelectCar,
  onSelectMode,
  onSelectTime,
  onSelectWeather,
  onSelectQuality,
  onStart,
  onOpenGarage,
  onOpenSettings,
  onToggleFullscreen,
}: TitleOverlayProps) {
  const carList: CarId[] = ['rx7', 'r34', 'ae86'];
  const best =
    selectedMode === 'attack'
      ? bestScoreAttack
      : selectedMode === 'battle'
        ? bestScoreBattle
        : bestScoreFree;
  const modeLabel =
    selectedMode === 'attack'
      ? 'Drift Attack'
      : selectedMode === 'battle'
        ? '1v1 Battle'
        : 'Free Drift';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between safe-pad overflow-y-auto">
      {/* Soft top-left & bottom-left dark scrim for crisp readability without blurring 3D scene */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(105deg, rgba(6,9,15,0.82) 0%, rgba(6,9,15,0.38) 42%, rgba(6,9,15,0.06) 72%, rgba(6,9,15,0.28) 100%)',
        }}
      />

      {/* Top row: minimal brand mark + atmosphere/weather/quality switches */}
      <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
        <div className="pointer-events-auto max-w-xl">
          <div className="flex items-center gap-3 mb-1.5 [@media(max-height:460px)]:mb-0.5">
            <svg viewBox="0 0 280 68" className="h-11 sm:h-14 md:h-16 [@media(max-height:460px)]:h-9 w-auto" aria-label="TOUGE">
              <defs>
                <linearGradient id="tougeGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="70%" stopColor="#f8fafc" />
                  <stop offset="100%" stopColor="#cbd5e1" />
                </linearGradient>
              </defs>
              <polygon points="4,56 18,12 29,12 15,56" fill="#dc2626" />
              <text
                x="38"
                y="51"
                fill="url(#tougeGrad)"
                fontFamily="Chakra Petch, sans-serif"
                fontWeight="700"
                fontStyle="italic"
                fontSize="54"
                letterSpacing="5"
              >
                TOUGE
              </text>
              <line x1="38" y1="61" x2="262" y2="61" stroke="#f59e0b" strokeWidth="2.5" />
            </svg>
          </div>
          <p className="text-xs sm:text-sm [@media(max-height:460px)]:text-[10px] text-white/75 tracking-wide pl-1">
            Hakone Mountain Pass · {CAR_SPECS[selectedCar].chassisCode}
          </p>
        </div>

        {/* Right switches: Time, Weather & Graphics Quality */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          <div
            className="flex items-center gap-1 rounded-lg p-1 border border-white/12"
            style={{ backgroundColor: 'rgba(10, 13, 20, 0.82)' }}
          >
            {(['dusk', 'midnight', 'dawn'] as TimeOfDay[]).map((t) => (
              <button
                key={t}
                onClick={() => onSelectTime(t)}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  timeOfDay === t
                    ? 'bg-amber-500 text-[#0b0e14]'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {t === 'dusk' ? 'Twilight' : t === 'midnight' ? 'Midnight' : 'Dawn'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <div
              className="flex items-center gap-1 rounded-lg p-1 border border-white/12"
              style={{ backgroundColor: 'rgba(10, 13, 20, 0.82)' }}
            >
              {(['clear', 'misty', 'rain', 'storm'] as WeatherMode[]).map((w) => (
                <button
                  key={w}
                  onClick={() => onSelectWeather(w)}
                  className={`min-h-[30px] px-2 py-0.5 text-[11px] font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                    weather === w
                      ? 'bg-sky-500/85 text-[#0b0e14]'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>

            <div
              className="flex items-center gap-1 rounded-lg p-1 border border-white/12"
              style={{ backgroundColor: 'rgba(10, 13, 20, 0.82)' }}
              title="Graphics Quality"
            >
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  onClick={() => onSelectQuality(q)}
                  className={`min-h-[30px] px-2 py-0.5 text-[11px] font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                    graphicsQuality === q
                      ? 'bg-white/20 text-white'
                      : 'text-white/55 hover:text-white'
                  }`}
                >
                  {q === 'medium' ? 'Med' : q}
                </button>
              ))}
              <button
                type="button"
                onClick={onOpenSettings}
                title="Advanced Graphics Settings"
                aria-label="Advanced Graphics Settings"
                className="min-h-[30px] w-[30px] flex items-center justify-center rounded-md text-amber-400 hover:bg-white/10 transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
                className={`min-h-[30px] w-[30px] flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isFullscreen ? 'text-amber-300 bg-white/10' : 'text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom area: car/mode selector + single dominant CTA + flat control hint */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 sm:gap-6 [@media(max-height:460px)]:gap-2 mt-4 [@media(max-height:460px)]:mt-1.5">
        <div className="pointer-events-auto flex flex-col gap-3 sm:gap-4 [@media(max-height:460px)]:gap-2 max-w-xl w-full">
          {/* Car Selector */}
          <div>
            <div className="text-xs [@media(max-height:460px)]:hidden text-white/55 mb-1.5 sm:mb-2 tracking-wide">
              Select Machine · All Unlocked
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {carList.map((cid) => {
                const sp = CAR_SPECS[cid];
                const active = selectedCar === cid;
                return (
                  <button
                    key={cid}
                    onClick={() => onSelectCar(cid)}
                    className={`min-h-[48px] text-left px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-500 text-white'
                        : 'border-white/12 text-white/70 hover:border-white/30 hover:text-white'
                    }`}
                    style={{
                      backgroundColor: active ? 'rgba(245, 158, 11, 0.16)' : 'rgba(10, 13, 20, 0.78)',
                    }}
                  >
                    <div className="font-display font-bold text-xs sm:text-sm tracking-wide whitespace-nowrap truncate">
                      {sp.name}
                    </div>
                    <div className="text-[10px] sm:text-[11px] text-white/60 whitespace-nowrap truncate">
                      {sp.baseHp} HP
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mode + Primary Action */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              onClick={onStart}
              className="flex items-center justify-center gap-2.5 min-h-[48px] px-6 sm:px-7 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0b0e14] font-display font-bold text-base tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              {selectedMode === 'battle' ? 'Start Battle' : 'Start Drift'}
            </button>

            <button
              onClick={onOpenGarage}
              className="flex items-center gap-2 min-h-[48px] px-4 py-3 rounded-lg border border-white/18 text-white hover:border-amber-400/70 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'rgba(10, 13, 20, 0.82)' }}
            >
              <Sliders className="w-4 h-4 text-amber-400" />
              Tune
            </button>

            {/* Mode segmented toggle */}
            <div
              className="flex items-center gap-1 rounded-lg p-1 border border-white/12"
              style={{ backgroundColor: 'rgba(10, 13, 20, 0.82)' }}
            >
              <button
                onClick={() => onSelectMode('free')}
                className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedMode === 'free' ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'
                }`}
              >
                Free Drift
              </button>
              <button
                onClick={() => onSelectMode('attack')}
                className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedMode === 'attack' ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'
                }`}
              >
                Attack · 2:00
              </button>
              <button
                onClick={() => onSelectMode('battle')}
                className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedMode === 'battle' ? 'bg-red-500/80 text-white' : 'text-white/60 hover:text-white'
                }`}
              >
                1v1 Rival
              </button>
            </div>
          </div>

          {best > 0 && (
            <div className="text-xs text-white/65 pl-0.5 font-mono-num">
              Personal Best ({modeLabel}):{' '}
              <span className="text-amber-400 font-bold">{best.toLocaleString()}</span> pts
            </div>
          )}
        </div>

        {/* Single flat control hint line */}
        <div
          className="hidden md:block [@media(max-height:460px)]:hidden px-4 py-2 rounded-lg border border-white/10 text-xs text-white/75 tracking-wide whitespace-nowrap self-end"
          style={{ backgroundColor: 'rgba(10, 13, 20, 0.72)' }}
        >
          WASD · Space Drift · Shift Nitro · P Photo · N Music
        </div>
        <div className="md:hidden [@media(max-height:460px)]:hidden text-[11px] text-white/60">
          Multi-touch arrows, analog slider, tilt &amp; Bluetooth gamepad supported.
        </div>
      </div>
    </div>
  );
});
