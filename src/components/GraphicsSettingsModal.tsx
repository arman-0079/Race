import { memo } from 'react';
import { Gauge, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  GRAPHICS_PRESETS,
  type AmbientOcclusionTier,
  type EnvironmentDetailTier,
  type GraphicsSettings,
  type ParticleQualityTier,
  type PerformanceTelemetry,
  type PostProcessingTier,
  type ReflectionQualityTier,
  type ShadowQualityTier,
  type TextureQualityTier,
  type ViewDistanceTier,
} from '../game/graphicsSettings';
import type { GraphicsQuality } from '../game/types';

interface GraphicsSettingsModalProps {
  settings: GraphicsSettings;
  telemetry: PerformanceTelemetry | null;
  onChange: (next: GraphicsSettings) => void;
  onApplyPreset: (preset: GraphicsQuality) => void;
  onClose: () => void;
}

function SegmentedRow<T extends string>({
  label,
  value,
  options,
  onSelect,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onSelect: (v: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[11px] font-medium text-white/65 tracking-wide">{label}</div>
      <div className="flex flex-wrap gap-1 bg-white/5 p-1 rounded-lg border border-white/10">
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onSelect(opt.id)}
            className={`flex-1 min-w-[44px] py-1.5 px-2 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              value === opt.id
                ? 'bg-amber-500 text-[#0b0e14] font-semibold'
                : 'text-white/65 hover:text-white hover:bg-white/6'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export const GraphicsSettingsModal = memo(function GraphicsSettingsModal({
  settings,
  telemetry,
  onChange,
  onApplyPreset,
  onClose,
}: GraphicsSettingsModalProps) {
  const updateField = <K extends keyof GraphicsSettings>(key: K, val: GraphicsSettings[K]) => {
    onChange({
      ...settings,
      [key]: val,
      preset: key === 'autoAdapt' || key === 'vsync' ? settings.preset : 'custom',
    });
  };

  const presetList: { id: GraphicsQuality; label: string; sub: string }[] = [
    { id: 'low', label: 'Low', sub: 'Max FPS' },
    { id: 'medium', label: 'Medium', sub: 'Balanced' },
    { id: 'high', label: 'High', sub: 'Enhanced' },
    { id: 'ultra', label: 'Ultra', sub: 'Max Visual' },
  ];

  const fpsColor =
    !telemetry
      ? 'text-white/70'
      : telemetry.fps >= 54
        ? 'text-emerald-400'
        : telemetry.fps >= 38
          ? 'text-amber-400'
          : 'text-red-400';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      style={{ backgroundColor: 'rgba(5, 8, 14, 0.78)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-white/15 overflow-hidden"
        style={{ backgroundColor: 'rgba(11, 15, 23, 0.98)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4.5 h-4.5 text-amber-400" />
            <div>
              <h2 className="font-display font-bold text-lg text-white tracking-wide leading-tight">
                Graphics & Performance
              </h2>
              <div className="text-[11px] text-white/50">
                Real-time renderer tuning · {settings.preset === 'custom' ? 'Custom Profile' : `${settings.preset.toUpperCase()} Preset`}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-lg border border-white/12 flex items-center justify-center text-white/70 hover:text-white hover:border-white/35 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {/* Live Telemetry Readout (inside settings only, keeping HUD uncluttered) */}
          {telemetry && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded-lg border border-white/10 bg-white/[0.03] font-mono-num">
              <div>
                <div className="text-[10px] text-white/45 uppercase">FPS</div>
                <div className={`text-sm font-bold ${fpsColor}`}>{Math.round(telemetry.fps)}</div>
              </div>
              <div>
                <div className="text-[10px] text-white/45 uppercase">Frame</div>
                <div className="text-sm font-bold text-white">{telemetry.frameTimeMs.toFixed(1)} ms</div>
              </div>
              <div>
                <div className="text-[10px] text-white/45 uppercase">Draw Calls</div>
                <div className="text-sm font-bold text-white">{telemetry.drawCalls}</div>
              </div>
              <div>
                <div className="text-[10px] text-white/45 uppercase">Triangles</div>
                <div className="text-sm font-bold text-white">{Math.round(telemetry.triangles / 1000)}k</div>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <div className="text-[10px] text-white/45 uppercase">Active Scale</div>
                <div className="text-sm font-bold text-amber-400">
                  {Math.round(telemetry.effectiveScale * 100)}%
                  <span className="ml-1 text-[10px] font-normal text-white/50 capitalize">
                    ({telemetry.adaptStatus})
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Presets */}
          <div>
            <div className="text-[11px] font-medium text-white/60 mb-1.5 tracking-wide">Quality Preset</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {presetList.map((p) => {
                const active = settings.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onApplyPreset(p.id)}
                    className={`py-2.5 px-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-500 bg-amber-500/15 text-white'
                        : 'border-white/12 bg-white/[0.03] text-white/75 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <div className="font-display font-bold text-sm tracking-wide">{p.label}</div>
                    <div className="text-[10px] text-white/55">{p.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Adaptive Performance Switch */}
          <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg border border-white/12 bg-white/[0.03]">
            <div className="flex items-start gap-2.5">
              <Gauge className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-white">Adaptive Performance Manager</div>
                <div className="text-[11px] text-white/55">
                  Monitors frame pacing and smoothly scales resolution & reflections to stabilize FPS without flickering.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updateField('autoAdapt', !settings.autoAdapt)}
              className={`shrink-0 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer border ${
                settings.autoAdapt
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                  : 'bg-white/5 border-white/15 text-white/60 hover:text-white'
              }`}
            >
              {settings.autoAdapt ? 'Auto On' : 'Manual'}
            </button>
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-white/65 font-medium">Render Resolution Scale</span>
                <span className="font-mono-num text-amber-400 font-semibold">
                  {Math.round(settings.resolutionScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.25}
                step={0.05}
                value={settings.resolutionScale}
                onChange={(e) => updateField('resolutionScale', parseFloat(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-white/65 font-medium">Motion Blur</span>
                <span className="font-mono-num text-amber-400 font-semibold">
                  {Math.round(settings.motionBlur * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.motionBlur}
                onChange={(e) => updateField('motionBlur', parseFloat(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Detailed Controls Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <SegmentedRow<ShadowQualityTier>
              label="Shadow Quality"
              value={settings.shadowQuality}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'low', label: 'Low' },
                { id: 'medium', label: 'Med' },
                { id: 'high', label: 'High' },
                { id: 'ultra', label: 'Ultra' },
              ]}
              onSelect={(v) => updateField('shadowQuality', v)}
            />

            <SegmentedRow<ReflectionQualityTier>
              label="Reflection Quality"
              value={settings.reflectionQuality}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'low', label: 'Low' },
                { id: 'medium', label: 'Med' },
                { id: 'high', label: 'High' },
                { id: 'ultra', label: 'Ultra' },
              ]}
              onSelect={(v) => updateField('reflectionQuality', v)}
            />

            <SegmentedRow<TextureQualityTier>
              label="Texture Filtering"
              value={settings.textureQuality}
              options={[
                { id: 'low', label: 'Low' },
                { id: 'medium', label: 'Med' },
                { id: 'high', label: 'High' },
              ]}
              onSelect={(v) => updateField('textureQuality', v)}
            />

            <SegmentedRow<AmbientOcclusionTier>
              label="Ambient Occlusion"
              value={settings.ambientOcclusion}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'low', label: 'Low' },
                { id: 'high', label: 'High' },
              ]}
              onSelect={(v) => updateField('ambientOcclusion', v)}
            />

            <SegmentedRow<PostProcessingTier>
              label="Post Processing (Bloom & Grade)"
              value={settings.postProcessing}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'basic', label: 'Basic' },
                { id: 'full', label: 'Full' },
              ]}
              onSelect={(v) => updateField('postProcessing', v)}
            />

            <SegmentedRow<ViewDistanceTier>
              label="View Distance"
              value={settings.viewDistance}
              options={[
                { id: 'near', label: 'Near' },
                { id: 'medium', label: 'Med' },
                { id: 'far', label: 'Far' },
                { id: 'ultra', label: 'Ultra' },
              ]}
              onSelect={(v) => updateField('viewDistance', v)}
            />

            <SegmentedRow<EnvironmentDetailTier>
              label="Environment Detail (LOD)"
              value={settings.environmentDetail}
              options={[
                { id: 'low', label: 'Low' },
                { id: 'medium', label: 'Med' },
                { id: 'high', label: 'High' },
                { id: 'ultra', label: 'Ultra' },
              ]}
              onSelect={(v) => updateField('environmentDetail', v)}
            />

            <SegmentedRow<ParticleQualityTier>
              label="Particle Quality"
              value={settings.particleQuality}
              options={[
                { id: 'low', label: 'Low' },
                { id: 'medium', label: 'Med' },
                { id: 'high', label: 'High' },
                { id: 'ultra', label: 'Ultra' },
              ]}
              onSelect={(v) => updateField('particleQuality', v)}
            />

            <SegmentedRow<'on' | 'off'>
              label="Anti-Aliasing"
              value={settings.antiAliasing ? 'on' : 'off'}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'on', label: 'Smooth' },
              ]}
              onSelect={(v) => updateField('antiAliasing', v === 'on')}
            />

            <SegmentedRow<'on' | 'off'>
              label="Frame Sync (V-Sync)"
              value={settings.vsync ? 'on' : 'off'}
              options={[
                { id: 'on', label: 'Display Sync' },
                { id: 'off', label: 'Low Latency' },
              ]}
              onSelect={(v) => updateField('vsync', v === 'on')}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-white/10 bg-white/[0.02]">
          <button
            type="button"
            onClick={() => onApplyPreset(settings.preset === 'custom' ? 'high' : settings.preset)}
            className="flex items-center gap-1.5 text-xs text-white/60 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0b0e14] font-display font-bold text-sm tracking-wide transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
});

export { GRAPHICS_PRESETS };
