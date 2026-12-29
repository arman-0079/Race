import { useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, Download, RotateCcw } from 'lucide-react';
import type { PhotoFilter, PhotoSettings, TimeOfDay, WeatherMode } from '../game/types';

interface PhotoModeOverlayProps {
  settings: PhotoSettings;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  onChangeSettings: (partial: Partial<PhotoSettings>) => void;
  onChangeTime: (tod: TimeOfDay) => void;
  onChangeWeather: (w: WeatherMode) => void;
  onResetCamera: () => void;
  onCapture: () => void;
  onExit: () => void;
}

const FILTERS: { id: PhotoFilter; label: string }[] = [
  { id: 'none', label: 'Natural' },
  { id: 'tokyo_night', label: 'Tokyo Night' },
  { id: 'film_90s', label: '90s Film' },
  { id: 'golden', label: 'Golden Hour' },
  { id: 'noir', label: 'Noir B&W' },
  { id: 'cyber', label: 'Cyber Split' },
];

export function PhotoModeOverlay({
  settings,
  timeOfDay,
  weather,
  onChangeSettings,
  onChangeTime,
  onChangeWeather,
  onResetCamera,
  onCapture,
  onExit,
}: PhotoModeOverlayProps) {
  const [panelOpen, setPanelOpen] = useState(true);
  const [savedFlash, setSavedFlash] = useState(false);

  const handleSave = () => {
    onCapture();
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1400);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between safe-pad">
      {/* Top Action Bar */}
      <div className="pointer-events-auto flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="flex items-center gap-2 min-h-[40px] px-3.5 rounded-lg border border-white/15 text-xs font-medium text-white hover:border-amber-400/70 transition-colors cursor-pointer"
          style={{ backgroundColor: 'rgba(10, 13, 20, 0.86)' }}
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Drive
        </button>

        <div className="hidden sm:block text-xs text-white/75 px-3 py-1.5 rounded-lg border border-white/10" style={{ backgroundColor: 'rgba(10, 13, 20, 0.72)' }}>
          Drag to Orbit · Scroll to Zoom · P to Exit
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetCamera}
            title="Reset Camera"
            className="flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-white/15 text-xs text-white/85 hover:text-white hover:border-white/35 transition-colors cursor-pointer"
            style={{ backgroundColor: 'rgba(10, 13, 20, 0.86)' }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-2 min-h-[40px] px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0b0e14] font-display font-bold text-xs tracking-wider transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            {savedFlash ? 'Saved PNG' : 'Capture PNG'}
          </button>
        </div>
      </div>

      {/* Bottom Collapsible Photo Controls */}
      <div className="pointer-events-auto flex flex-col items-center w-full max-w-4xl mx-auto">
        <button
          type="button"
          onClick={() => setPanelOpen((v) => !v)}
          className="flex items-center gap-1.5 min-h-[34px] px-4 rounded-t-lg border border-b-0 border-white/15 text-xs font-medium text-white/90 hover:text-amber-400 transition-colors cursor-pointer"
          style={{ backgroundColor: 'rgba(10, 13, 20, 0.88)' }}
        >
          {panelOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {panelOpen ? 'Hide Controls' : 'Photo Controls'}
        </button>

        {panelOpen && (
          <div
            className="w-full rounded-xl border border-white/15 p-3 sm:p-4 flex flex-col gap-3"
            style={{ backgroundColor: 'rgba(10, 13, 20, 0.90)' }}
          >
            {/* Row 1: Filters + Time + Weather */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onChangeSettings({ filter: f.id })}
                    className={`px-2.5 py-1.5 text-[11px] rounded-md border whitespace-nowrap cursor-pointer transition-colors ${
                      settings.filter === f.id
                        ? 'border-amber-400 bg-amber-500/20 text-amber-300 font-medium'
                        : 'border-white/14 text-white/70 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['dusk', 'midnight', 'dawn'] as TimeOfDay[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onChangeTime(t)}
                    className={`px-2 py-1 text-[11px] rounded-md border cursor-pointer ${
                      timeOfDay === t
                        ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                        : 'border-white/14 text-white/65 hover:text-white'
                    }`}
                  >
                    {t === 'dusk' ? 'Dusk' : t === 'midnight' ? 'Night' : 'Dawn'}
                  </button>
                ))}
                <span className="text-white/25 mx-0.5">|</span>
                {(['clear', 'misty', 'rain', 'storm'] as WeatherMode[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onChangeWeather(w)}
                    className={`px-2 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                      weather === w
                        ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                        : 'border-white/14 text-white/65 hover:text-white'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 2: Optics Sliders */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5">
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-white/70">FOV</span>
                  <span className="font-mono-num text-amber-400">{Math.round(settings.fov)}°</span>
                </div>
                <input
                  type="range"
                  min={28}
                  max={88}
                  step={1}
                  value={settings.fov}
                  onChange={(e) => onChangeSettings({ fov: parseFloat(e.target.value) })}
                  className="touge-slider"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-white/70">Dutch Roll</span>
                  <span className="font-mono-num text-amber-400">{Math.round(settings.rollDeg)}°</span>
                </div>
                <input
                  type="range"
                  min={-22}
                  max={22}
                  step={1}
                  value={settings.rollDeg}
                  onChange={(e) => onChangeSettings({ rollDeg: parseFloat(e.target.value) })}
                  className="touge-slider"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-white/70">Exposure</span>
                  <span className="font-mono-num text-amber-400">{settings.exposure.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.65}
                  max={1.7}
                  step={0.02}
                  value={settings.exposure}
                  onChange={(e) => onChangeSettings({ exposure: parseFloat(e.target.value) })}
                  className="touge-slider"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-white/70">Bloom Glow</span>
                  <span className="font-mono-num text-amber-400">{settings.bloom.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.4}
                  step={0.02}
                  value={settings.bloom}
                  onChange={(e) => onChangeSettings({ bloom: parseFloat(e.target.value) })}
                  className="touge-slider"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
