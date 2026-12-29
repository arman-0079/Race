import { memo, useEffect, useMemo, useState } from 'react';
import { Aperture, Camera, Gamepad2, Maximize2, Minimize2, Music, Pause, RotateCcw, Sliders, SlidersHorizontal, Volume2, VolumeX, Flame } from 'lucide-react';
import type { HudSnapshot, InputState } from '../game/types';
import { TouchControls, type TouchMode } from './TouchControls';

interface HudOverlayProps {
  hud: HudSnapshot;
  garageOpen: boolean;
  isFullscreen: boolean;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onEnterPhoto: () => void;
  onCycleCamera: () => void;
  onToggleGarage: () => void;
  onResetCar: () => void;
  onPause: () => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
  onTouchInput: (partial: Partial<InputState>) => void;
  mapCoord: [number, number];
  rivalMapCoord: [number, number] | null;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    window.innerWidth < 768
  );
}

export const HudOverlay = memo(function HudOverlay({
  hud,
  garageOpen,
  isFullscreen,
  onToggleMute,
  onToggleMusic,
  onEnterPhoto,
  onCycleCamera,
  onToggleGarage,
  onResetCar,
  onPause,
  onOpenSettings,
  onToggleFullscreen,
  onTouchInput,
  mapCoord,
  rivalMapCoord,
}: HudOverlayProps) {
  const [showTouchPad, setShowTouchPad] = useState<boolean>(detectTouchDevice);
  const [touchMode, setTouchMode] = useState<TouchMode>(() => {
    try {
      const saved = localStorage.getItem('touge_touch_mode');
      if (saved === 'buttons' || saved === 'slider' || saved === 'tilt') return saved;
    } catch {
      // ignore
    }
    return 'buttons';
  });
  const [autoGas, setAutoGas] = useState<boolean>(() => {
    try {
      return localStorage.getItem('touge_auto_gas') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const onResize = () => {
      if (mq.matches || window.innerWidth < 768) {
        setShowTouchPad(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleChangeTouchMode = (m: TouchMode) => {
    setTouchMode(m);
    try {
      localStorage.setItem('touge_touch_mode', m);
    } catch {
      // ignore
    }
  };

  const handleToggleAutoGas = () => {
    setAutoGas((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('touge_auto_gas', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const rpmArcTotal = 210;
  const rpmDashOffset = rpmArcTotal * (1 - hud.rpmNorm);
  const rpmColor = hud.rpmNorm > 0.85 ? '#ef4444' : hud.rpmNorm > 0.65 ? '#f59e0b' : '#e2e8f0';

  const polylinePts = useMemo(
    () => hud.minimapTrack.map(([nx, nz]) => `${50 + nx * 42},${50 + nz * 42}`).join(' '),
    [hud.minimapTrack]
  );

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between safe-pad">
        {/* Subtle red vignette flash on hard guardrail hit */}
        {hud.wallHitFlash > 0.15 && (
          <div
            className="pointer-events-none fixed inset-0 border-4 border-red-500/50 transition-opacity duration-75"
            style={{ opacity: Math.min(1, hud.wallHitFlash) }}
          />
        )}

        {/* TOP BAR: Score (left) | Live Drift Combo (center) | Actions + Minimap (right) */}
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          {/* Top-left: Total score & zone */}
          <div
            className="px-3 py-1.5 sm:px-4 sm:py-2.5 rounded-lg border border-white/12 min-w-[116px] sm:min-w-[168px]"
            style={{ backgroundColor: 'rgba(10, 13, 20, 0.82)' }}
          >
            <div className="text-[10px] sm:text-[11px] text-white/55 tracking-wide truncate max-w-[150px] sm:max-w-none">
              {hud.zoneName} · L{hud.lapNumber}
            </div>
            <div className="font-display font-bold text-xl sm:text-3xl text-white font-mono-num leading-tight">
              {hud.totalScore.toLocaleString()}
            </div>
            <div className="hidden sm:block text-[11px] text-white/50 font-mono-num">
              Best {hud.bestScore.toLocaleString()} · Max {hud.maxDriftAngle}°
            </div>
          </div>

          {/* Top-center: Active Drift Combo Callout */}
          <div className="flex flex-col items-center gap-1 mt-0.5">
            {(hud.driftScoreCurrent > 0 || hud.isDrifting) && (
              <div
                className="px-3 py-1.5 sm:px-5 sm:py-2 rounded-lg border border-amber-500/50 flex flex-col items-center"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.88)' }}
              >
                <div className="flex items-baseline gap-1.5 sm:gap-2.5">
                  <span className="font-display font-bold text-lg sm:text-3xl text-amber-400 font-mono-num">
                    +{Math.round(hud.driftScoreCurrent).toLocaleString()}
                  </span>
                  <span className="font-display font-bold text-sm sm:text-lg text-white font-mono-num">
                    ×{hud.driftMultiplier}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[10px] sm:text-[11px] text-white/70 font-mono-num">
                  <span>{Math.abs(hud.slipAngleDeg)}°</span>
                  <span className="hidden sm:inline">·</span>
                  <span className="hidden sm:inline">{hud.isDrifting ? 'DRIFTING' : 'CHAIN WINDOW'}</span>
                </div>
                <div className="w-24 sm:w-40 h-1 bg-white/15 rounded-full overflow-hidden mt-1">
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${Math.round(hud.driftChainTimer * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {hud.mode === 'battle' && hud.rivalActive && (
              <div
                className={`px-3 py-1 rounded-lg border flex items-center gap-2 text-[11px] font-mono-num whitespace-nowrap ${
                  hud.tandemActive
                    ? 'border-sky-400/75 text-sky-300'
                    : 'border-red-500/45 text-white/90'
                }`}
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.86)' }}
              >
                <span className={hud.rivalGapMeters >= 0 ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                  {hud.rivalGapMeters >= 0 ? `LEAD +${hud.rivalGapMeters}m` : `CHASE ${hud.rivalGapMeters}m`}
                </span>
                <span className="text-white/30">|</span>
                <span className="text-white/65">
                  Rival <span className="text-red-400 font-bold">{hud.rivalScore.toLocaleString()}</span>
                </span>
                {hud.tandemActive && (
                  <>
                    <span className="text-white/30">|</span>
                    <span className="text-sky-300 font-display font-bold tracking-wide">TANDEM</span>
                  </>
                )}
              </div>
            )}

            {hud.clipBonusFlash && (
              <div
                className="px-2.5 py-0.5 sm:px-3.5 sm:py-1 rounded-md border border-emerald-400/50 text-emerald-300 font-display font-bold text-xs sm:text-sm tracking-wide whitespace-nowrap"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.9)' }}
              >
                {hud.clipBonusFlash}
              </div>
            )}
          </div>

          {/* Top-right: Controls (>= 44px on mobile) + Minimap + Compact Mobile Speed */}
          <div className="flex flex-col items-end gap-1.5 sm:gap-2">
            <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 flex-wrap justify-end">
              {(hud.mode === 'attack' || hud.mode === 'battle') && (
                <div
                  className={`px-2.5 sm:px-3.5 min-h-[40px] sm:min-h-[38px] flex items-center rounded-lg border font-mono-num font-bold text-xs sm:text-sm ${
                    hud.timeRemaining <= 15
                      ? 'border-red-500/70 text-red-400'
                      : 'border-white/12 text-white'
                  }`}
                  style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
                >
                  {formatTimer(hud.timeRemaining)}
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowTouchPad((p) => !p)}
                title="Toggle Touch Controls"
                className={`min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                  showTouchPad
                    ? 'border-amber-500/70 text-amber-400'
                    : 'border-white/12 text-white/75 hover:text-white hover:border-white/35'
                }`}
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <Gamepad2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onEnterPhoto}
                title="Photo Mode (P)"
                className="min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 rounded-lg border border-white/12 flex items-center justify-center text-white/80 hover:text-amber-300 hover:border-amber-400/60 transition-colors cursor-pointer"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <Aperture className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleGarage}
                title="Tuning & Garage (H)"
                className={`min-h-[40px] px-2.5 sm:h-9 sm:min-h-0 sm:px-3 rounded-lg border flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  garageOpen
                    ? 'border-amber-500 text-amber-400'
                    : 'border-white/12 text-white/85 hover:border-white/35'
                }`}
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <Sliders className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">Tune</span>
              </button>

              <button
                type="button"
                onClick={onCycleCamera}
                title="Switch Camera (C)"
                className="min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 rounded-lg border border-white/12 flex items-center justify-center text-white/80 hover:text-white hover:border-white/35 transition-colors cursor-pointer"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <Camera className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onResetCar}
                title="Reset on Road (R)"
                className="hidden sm:flex h-9 w-9 rounded-lg border border-white/12 items-center justify-center text-white/80 hover:text-white hover:border-white/35 transition-colors cursor-pointer"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleMusic}
                title="Toggle Soundtrack (N)"
                className={`min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                  hud.musicMuted
                    ? 'border-white/12 text-white/35 hover:text-white/70'
                    : 'border-amber-500/45 text-amber-300 hover:border-amber-400'
                }`}
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <Music className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                title="Toggle Audio (M)"
                className="min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 rounded-lg border border-white/12 flex items-center justify-center text-white/80 hover:text-white hover:border-white/35 transition-colors cursor-pointer"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                {hud.muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                title="Graphics Settings"
                className="min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 [@media(max-height:460px)]:h-8 [@media(max-height:460px)]:w-8 [@media(max-height:460px)]:min-h-0 [@media(max-height:460px)]:min-w-0 rounded-lg border border-white/12 flex items-center justify-center text-white/80 hover:text-amber-300 hover:border-amber-400/60 transition-colors cursor-pointer"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
                className={`min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 [@media(max-height:460px)]:h-8 [@media(max-height:460px)]:w-8 [@media(max-height:460px)]:min-h-0 [@media(max-height:460px)]:min-w-0 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                  isFullscreen
                    ? 'border-amber-500/60 text-amber-300'
                    : 'border-white/12 text-white/80 hover:text-white hover:border-white/35'
                }`}
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onPause}
                title="Pause (Esc)"
                className="min-h-[40px] min-w-[40px] sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0 rounded-lg border border-white/12 flex items-center justify-center text-white/80 hover:text-white hover:border-white/35 transition-colors cursor-pointer"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.84)' }}
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>

            {/* Compact speed + gear + nitro pill on mobile/touch when touch pad occupies bottom corners */}
            {showTouchPad && !garageOpen && (
              <div
                className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-white/12"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.82)' }}
              >
                <div className="flex items-baseline gap-1">
                  <span className="font-mono-num font-bold text-lg text-white leading-none">
                    {hud.speedKmh}
                  </span>
                  <span className="text-[9px] text-white/55">KM/H</span>
                </div>
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/60 font-display font-bold text-xs text-amber-300 leading-none">
                  {hud.gear === -1 ? 'R' : hud.gear}
                </span>
                <div className="flex items-center gap-1 w-14">
                  <Flame className={`w-3 h-3 shrink-0 ${hud.isNitroActive ? 'text-sky-400' : 'text-white/45'}`} />
                  <div className="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className={`h-full ${hud.isNitroActive ? 'bg-sky-400' : 'bg-amber-500'}`}
                      style={{ width: `${Math.round(hud.nitro * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Sleek corner minimap (desktop & tablet when touch pad doesn't crowd short landscape screen) */}
            {!garageOpen && (
              <div
                className="hidden sm:block [@media(max-height:460px)]:hidden w-24 h-24 rounded-lg border border-white/12 p-1.5"
                style={{ backgroundColor: 'rgba(10, 13, 20, 0.72)' }}
              >
                <svg viewBox="0 0 100 100" className="w-full h-full">
                  <polygon
                    points={polylinePts}
                    fill="none"
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="3.5"
                    strokeLinejoin="round"
                  />
                  {rivalMapCoord && (
                    <circle
                      cx={50 + rivalMapCoord[0] * 42}
                      cy={50 + rivalMapCoord[1] * 42}
                      r="3.8"
                      fill="#ef4444"
                      stroke="#0b0e14"
                      strokeWidth="1.3"
                    />
                  )}
                  <circle
                    cx={50 + mapCoord[0] * 42}
                    cy={50 + mapCoord[1] * 42}
                    r="4.2"
                    fill="#f59e0b"
                    stroke="#0b0e14"
                    strokeWidth="1.5"
                  />
                </svg>
              </div>
            )}
          </div>
        </div>

        {/* DESKTOP BOTTOM BAR (hidden when TouchControls pad is active) */}
        {!showTouchPad && !garageOpen && (
          <div className="flex items-end justify-between gap-4">
            <div className="text-[11px] text-white/55 px-1">
              Cam: <span className="text-white/80 capitalize">{hud.cameraMode}</span> · H Tune · Shift Nitro · Space Drift
            </div>

            <div
              className="relative px-4 pt-3 pb-2.5 rounded-xl border border-white/12 flex flex-col items-end min-w-[164px]"
              style={{ backgroundColor: 'rgba(10, 13, 20, 0.85)' }}
            >
              <svg viewBox="0 0 120 72" className="w-36 h-20 overflow-visible">
                <path
                  d="M 10 64 A 50 50 0 0 1 110 64"
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M 10 64 A 50 50 0 0 1 110 64"
                  fill="none"
                  stroke={rpmColor}
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={rpmArcTotal}
                  strokeDashoffset={rpmDashOffset}
                />
                <text
                  x="60"
                  y="49"
                  textAnchor="middle"
                  fill="#ffffff"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fontSize="28"
                >
                  {hud.speedKmh}
                </text>
                <text
                  x="60"
                  y="63"
                  textAnchor="middle"
                  fill="rgba(255,255,255,0.55)"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize="9"
                >
                  KM/H
                </text>
                <rect x="86" y="10" width="22" height="20" rx="4" fill="rgba(245,158,11,0.18)" stroke="#f59e0b" strokeWidth="1" />
                <text
                  x="97"
                  y="24"
                  textAnchor="middle"
                  fill="#fbbf24"
                  fontFamily="Chakra Petch, sans-serif"
                  fontWeight="700"
                  fontSize="13"
                >
                  {hud.gear === -1 ? 'R' : hud.gear}
                </text>
              </svg>

              <div className="w-full flex items-center gap-2 mt-1">
                <Flame
                  className={`w-3.5 h-3.5 shrink-0 ${
                    hud.isNitroActive ? 'text-sky-400' : 'text-white/50'
                  }`}
                />
                <div className="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-75 ${
                      hud.isNitroActive ? 'bg-sky-400' : 'bg-amber-500'
                    }`}
                    style={{ width: `${Math.round(hud.nitro * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Dedicated multi-touch racing control pad */}
      <TouchControls
        visible={showTouchPad && !garageOpen}
        touchMode={touchMode}
        autoGas={autoGas}
        onChangeMode={handleChangeTouchMode}
        onToggleAutoGas={handleToggleAutoGas}
        onTouchInput={onTouchInput}
      />
    </>
  );
});
