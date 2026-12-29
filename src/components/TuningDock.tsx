import { memo, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import {
  ACCENT_SWATCHES,
  CAR_SPECS,
  DEFAULT_TUNING,
  PAINT_SWATCHES,
  TUNING_PRESETS,
  UNDERGLOW_SWATCHES,
  type CarId,
  type ExhaustStyle,
  type GraphicsQuality,
  type HoodStyle,
  type LiveryStyle,
  type PaintFinish,
  type SplitterStyle,
  type TimeOfDay,
  type TuningConfig,
  type WeatherMode,
  type WheelStyle,
  type WindowTint,
  type WingStyle,
} from '../game/types';

type DockTab = 'physics' | 'stance' | 'textures' | 'parts';

interface TuningDockProps {
  open: boolean;
  onToggle: () => void;
  tuning: TuningConfig;
  carId: CarId;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  graphicsQuality: GraphicsQuality;
  onChangeTuning: (next: TuningConfig) => void;
  onChangeCar: (car: CarId) => void;
  onChangeTime: (tod: TimeOfDay) => void;
  onChangeWeather: (w: WeatherMode) => void;
  onChangeQuality: (q: GraphicsQuality) => void;
}

function SliderRow({
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 min-w-[150px]">
      <div className="flex items-center justify-between text-xs">
        <span className="text-white/75">{label}</span>
        <span className="font-mono-num text-amber-400 font-semibold">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="touge-slider"
      />
    </div>
  );
}

export const TuningDock = memo(function TuningDock({
  open,
  onToggle,
  tuning,
  carId,
  timeOfDay,
  weather,
  graphicsQuality,
  onChangeTuning,
  onChangeCar,
  onChangeTime,
  onChangeWeather,
  onChangeQuality,
}: TuningDockProps) {
  const [tab, setTab] = useState<DockTab>('physics');

  const set = <K extends keyof TuningConfig>(key: K, val: TuningConfig[K]) => {
    onChangeTuning({ ...tuning, [key]: val });
  };

  const applyPreset = (presetKey: string) => {
    const p = TUNING_PRESETS[presetKey];
    if (!p) return;
    onChangeTuning({ ...tuning, ...p.values });
  };

  return (
    <div
      className={`fixed left-1/2 -translate-x-1/2 z-30 flex-col items-center pointer-events-none ${
        open ? 'flex' : 'hidden md:flex'
      }`}
      style={{
        bottom: 'max(0.5rem, env(safe-area-inset-bottom))',
        width: 'min(960px, calc(100vw - 16px))',
      }}
    >
      {/* Collapse / Expand tab attached to top edge of dock */}
      <button
        type="button"
        onClick={onToggle}
        className="pointer-events-auto flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-t-lg border border-b-0 border-white/15 text-xs font-medium text-white/90 hover:text-amber-400 transition-colors cursor-pointer whitespace-nowrap"
        style={{ backgroundColor: 'rgba(10, 13, 20, 0.92)' }}
      >
        {open ? (
          <>
            <ChevronDown className="w-3.5 h-3.5" />
            Hide Garage (H)
          </>
        ) : (
          <>
            <ChevronUp className="w-3.5 h-3.5 text-amber-400" />
            Tuning & Garage
          </>
        )}
      </button>

      {/* Main Dock Panel */}
      {open && (
        <div
          className="pointer-events-auto w-full max-h-[46vh] overflow-y-auto touge-scroll rounded-xl border border-white/15 p-3.5 sm:p-4 flex flex-col gap-3"
          style={{ backgroundColor: 'rgba(10, 13, 20, 0.94)' }}
        >
          {/* Header Row: Tabs + Quick Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              {(
                [
                  { id: 'physics', label: 'Drift & Power' },
                  { id: 'stance', label: 'Stance' },
                  { id: 'textures', label: 'Paint & Liveries' },
                  { id: 'parts', label: 'Parts & Map' },
                ] as { id: DockTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    tab === t.id
                      ? 'bg-amber-500 text-[#0b0e14]'
                      : 'text-white/70 hover:text-white hover:bg-white/8'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-[11px] text-white/50">
                Drag screen to orbit car
              </span>
              <button
                onClick={() => onChangeTuning({ ...DEFAULT_TUNING })}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-white/15 text-[11px] text-white/75 hover:text-white hover:border-white/35 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
          </div>

          {/* TAB 1: PHYSICS & PRESETS */}
          {tab === 'physics' && (
            <div className="flex flex-col gap-3">
              {/* Presets row */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-white/50 mr-1">Presets:</span>
                {Object.entries(TUNING_PRESETS).map(([key, preset]) => (
                  <button
                    key={key}
                    onClick={() => applyPreset(key)}
                    title={preset.desc}
                    className="px-2.5 py-1 rounded-md border border-white/14 bg-white/5 hover:border-amber-400/70 hover:text-amber-300 text-[11px] text-white/85 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3">
                <SliderRow
                  label="Engine Power"
                  valueLabel={`${tuning.horsepower} HP`}
                  min={300}
                  max={950}
                  step={10}
                  value={tuning.horsepower}
                  onChange={(v) => set('horsepower', v)}
                />
                <SliderRow
                  label="Tire Grip"
                  valueLabel={`${Math.round(tuning.tireGrip * 100)}%`}
                  min={0.25}
                  max={1.0}
                  step={0.01}
                  value={tuning.tireGrip}
                  onChange={(v) => set('tireGrip', v)}
                />
                <SliderRow
                  label="Drift Assist"
                  valueLabel={`${Math.round(tuning.driftAssist * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={tuning.driftAssist}
                  onChange={(v) => set('driftAssist', v)}
                />
                <SliderRow
                  label="Diff Lock (LSD)"
                  valueLabel={`${Math.round(tuning.diffLock * 100)}%`}
                  min={0.3}
                  max={1}
                  step={0.02}
                  value={tuning.diffLock}
                  onChange={(v) => set('diffLock', v)}
                />
                <SliderRow
                  label="Angle Kit"
                  valueLabel={`${tuning.steeringAngle}°`}
                  min={36}
                  max={68}
                  step={1}
                  value={tuning.steeringAngle}
                  onChange={(v) => set('steeringAngle', v)}
                />
                <SliderRow
                  label="Turbo Boost"
                  valueLabel={`${tuning.turboBoost.toFixed(2)} bar`}
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={tuning.turboBoost}
                  onChange={(v) => set('turboBoost', v)}
                />
                <SliderRow
                  label="Gear Ratio"
                  valueLabel={`${tuning.gearRatio.toFixed(2)}x`}
                  min={0.7}
                  max={1.3}
                  step={0.02}
                  value={tuning.gearRatio}
                  onChange={(v) => set('gearRatio', v)}
                />
                <SliderRow
                  label="Brake Bias"
                  valueLabel={`${Math.round(tuning.brakeBias * 100)}% F`}
                  min={0.2}
                  max={0.8}
                  step={0.02}
                  value={tuning.brakeBias}
                  onChange={(v) => set('brakeBias', v)}
                />
              </div>
            </div>
          )}

          {/* TAB 2: STANCE & SUSPENSION */}
          {tab === 'stance' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4 py-1">
              <SliderRow
                label="Ride Height"
                valueLabel={`${Math.round(tuning.rideHeight * 1000)} mm`}
                min={-0.14}
                max={0.06}
                step={0.01}
                value={tuning.rideHeight}
                onChange={(v) => set('rideHeight', v)}
              />
              <SliderRow
                label="Wheel Camber"
                valueLabel={`-${tuning.camber.toFixed(1)}°`}
                min={0}
                max={12}
                step={0.5}
                value={tuning.camber}
                onChange={(v) => set('camber', v)}
              />
              <SliderRow
                label="Suspension Stiffness"
                valueLabel={`${Math.round(tuning.suspensionStiff * 100)}%`}
                min={0.3}
                max={1.0}
                step={0.02}
                value={tuning.suspensionStiff}
                onChange={(v) => set('suspensionStiff', v)}
              />
            </div>
          )}

          {/* TAB 3: PAINT FINISH, LIVERY TEXTURES & UNDERGLOW */}
          {tab === 'textures' && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                {/* Paint Color */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] text-white/60">Base Paint</span>
                  <div className="flex items-center gap-1.5">
                    {PAINT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        title={sw.name}
                        onClick={() => set('paintColor', sw.hex)}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform hover:scale-110 ${
                          tuning.paintColor === sw.hex ? 'border-amber-400 scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Accent / Livery Color */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] text-white/60">Livery Accent</span>
                  <div className="flex items-center gap-1.5">
                    {ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        title={sw.name}
                        onClick={() => set('accentColor', sw.hex)}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform hover:scale-110 ${
                          tuning.accentColor === sw.hex ? 'border-amber-400 scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Underglow Neon */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] text-white/60">Underglow</span>
                  <div className="flex items-center gap-1.5">
                    {UNDERGLOW_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        title={sw.name}
                        onClick={() => set('underglow', sw.hex)}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform hover:scale-110 text-[9px] font-bold flex items-center justify-center ${
                          tuning.underglow === sw.hex ? 'border-amber-400 scale-110' : 'border-white/25'
                        }`}
                        style={{
                          backgroundColor: sw.hex === 'off' ? '#1c212b' : sw.hex,
                        }}
                      >
                        {sw.hex === 'off' ? '×' : ''}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Paint Finish Texture */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] text-white/60">Surface Finish Texture</span>
                  <div className="flex flex-wrap gap-1">
                    {(['gloss', 'metallic', 'matte', 'carbon', 'forged', 'satin'] as PaintFinish[]).map((f) => (
                      <button
                        key={f}
                        onClick={() => set('paintFinish', f)}
                        className={`px-2.5 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                          tuning.paintFinish === f
                            ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                            : 'border-white/14 text-white/70 hover:text-white'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Livery Decal Texture */}
                <div className="flex flex-col gap-1.5 md:col-span-2">
                  <span className="text-[11px] text-white/60">Livery Graphic Texture</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: 'clean', label: 'Clean' },
                        { id: 'drift_spec', label: '峠 Drift Spec' },
                        { id: 'stripes', label: 'Racing Stripes' },
                        { id: 'rising_sun', label: 'Rising Sun' },
                        { id: 'fuji_split', label: 'Fuji Split' },
                        { id: 'sakura', label: 'Sakura Flow' },
                        { id: 'camo', label: 'Noise Camo' },
                      ] as { id: LiveryStyle; label: string }[]
                    ).map((lv) => (
                      <button
                        key={lv.id}
                        onClick={() => set('livery', lv.id)}
                        className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer whitespace-nowrap ${
                          tuning.livery === lv.id
                            ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                            : 'border-white/14 text-white/70 hover:text-white'
                        }`}
                      >
                        {lv.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: VISUAL AERO PARTS, WHEELS, CAR & TIME OF DAY */}
          {tab === 'parts' && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {/* Car chassis */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Chassis</span>
                <div className="flex flex-wrap gap-1">
                  {(['rx7', 'r34', 'ae86'] as CarId[]).map((cid) => (
                    <button
                      key={cid}
                      onClick={() => onChangeCar(cid)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                        carId === cid
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {CAR_SPECS[cid].name.split(' ')[1] || cid.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Hood */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Hood</span>
                <div className="flex flex-wrap gap-1">
                  {(['stock', 'carbon', 'vented'] as HoodStyle[]).map((h) => (
                    <button
                      key={h}
                      onClick={() => set('hoodStyle', h)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        tuning.hoodStyle === h
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>

              {/* Wing */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Rear Wing</span>
                <div className="flex flex-wrap gap-1">
                  {(['stock', 'ducktail', 'gt'] as WingStyle[]).map((w) => (
                    <button
                      key={w}
                      onClick={() => set('wingStyle', w)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        tuning.wingStyle === w
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {w === 'gt' ? 'GT Wing' : w}
                    </button>
                  ))}
                </div>
              </div>

              {/* Exhaust */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Exhaust</span>
                <div className="flex flex-wrap gap-1">
                  {(['twin', 'quad', 'blast'] as ExhaustStyle[]).map((ex) => (
                    <button
                      key={ex}
                      onClick={() => set('exhaustStyle', ex)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        tuning.exhaustStyle === ex
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>

              {/* Wheel Style */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Wheels</span>
                <div className="flex flex-wrap gap-1">
                  {(['5spoke', 'mesh', 'turbofan'] as WheelStyle[]).map((ws) => (
                    <button
                      key={ws}
                      onClick={() => set('wheelStyle', ws)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        tuning.wheelStyle === ws
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {ws === '5spoke' ? '5-Spoke' : ws}
                    </button>
                  ))}
                </div>
              </div>

              {/* Rim Finish */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Rim Finish</span>
                <div className="flex flex-wrap gap-1">
                  {(['silver', 'bronze', 'gold', 'gunmetal', 'white'] as TuningConfig['rimFinish'][]).map((rf) => (
                    <button
                      key={rf}
                      onClick={() => set('rimFinish', rf)}
                      className={`px-2 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        tuning.rimFinish === rf
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {rf}
                    </button>
                  ))}
                </div>
              </div>

              {/* Front Splitter & Window Tint */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Aero / Tint</span>
                <div className="flex flex-wrap gap-1">
                  {(['street', 'race'] as SplitterStyle[]).map((sp) => (
                    <button
                      key={sp}
                      onClick={() => set('splitterStyle', sp)}
                      className={`px-2 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        tuning.splitterStyle === sp
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {sp}
                    </button>
                  ))}
                  {(['light', 'dark', 'amber'] as WindowTint[]).map((wt) => (
                    <button
                      key={wt}
                      onClick={() => set('windowTint', wt)}
                      className={`px-2 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        tuning.windowTint === wt
                          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {wt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Atmosphere */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Time of Day</span>
                <div className="flex flex-wrap gap-1">
                  {(['dusk', 'midnight', 'dawn'] as TimeOfDay[]).map((t) => (
                    <button
                      key={t}
                      onClick={() => onChangeTime(t)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        timeOfDay === t
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {t === 'dusk' ? 'Twilight' : t === 'midnight' ? 'Night' : 'Dawn'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Weather */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Weather</span>
                <div className="flex flex-wrap gap-1">
                  {(['clear', 'misty', 'rain', 'storm'] as WeatherMode[]).map((w) => (
                    <button
                      key={w}
                      onClick={() => onChangeWeather(w)}
                      className={`px-2 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        weather === w
                          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              {/* Graphics Quality */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/60">Graphics Quality</span>
                <div className="flex flex-wrap gap-1">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      onClick={() => onChangeQuality(q)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border capitalize cursor-pointer ${
                        graphicsQuality === q
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                          : 'border-white/14 text-white/70 hover:text-white'
                      }`}
                    >
                      {q === 'medium' ? 'Med' : q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
