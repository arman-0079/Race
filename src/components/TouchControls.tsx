import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame, Gauge, Smartphone, SlidersHorizontal, Hand } from 'lucide-react';
import type { InputState } from '../game/types';

export type TouchMode = 'buttons' | 'slider' | 'tilt';

interface TouchControlsProps {
  visible: boolean;
  touchMode: TouchMode;
  autoGas: boolean;
  onChangeMode: (mode: TouchMode) => void;
  onToggleAutoGas: () => void;
  onTouchInput: (partial: Partial<InputState>) => void;
}

interface HoldButtonProps {
  label: string;
  sublabel?: string;
  activeClass: string;
  baseClass: string;
  className?: string;
  onActiveChange: (active: boolean) => void;
  children?: React.ReactNode;
}

function HoldButton({
  label,
  sublabel,
  activeClass,
  baseClass,
  className = '',
  onActiveChange,
  children,
}: HoldButtonProps) {
  const [pressed, setPressed] = useState(false);
  const pointerIds = useRef<Set<number>>(new Set());

  const update = (active: boolean) => {
    setPressed(active);
    onActiveChange(active);
  };

  return (
    <button
      type="button"
      aria-label={label}
      className={`touch-pad flex flex-col items-center justify-center rounded-2xl border select-none transition-transform duration-75 ${
        pressed ? `${activeClass} scale-95` : baseClass
      } ${className}`}
      style={{
        backgroundColor: pressed ? undefined : 'rgba(10, 13, 20, 0.72)',
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        pointerIds.current.add(e.pointerId);
        update(true);
      }}
      onPointerUp={(e) => {
        pointerIds.current.delete(e.pointerId);
        if (pointerIds.current.size === 0) update(false);
      }}
      onPointerCancel={(e) => {
        pointerIds.current.delete(e.pointerId);
        if (pointerIds.current.size === 0) update(false);
      }}
      onLostPointerCapture={() => {
        pointerIds.current.clear();
        update(false);
      }}
    >
      {children || <span className="font-display font-bold text-xs tracking-wider">{label}</span>}
      {sublabel && <span className="text-[9px] text-white/60 leading-none mt-0.5">{sublabel}</span>}
    </button>
  );
}

export function TouchControls({
  visible,
  touchMode,
  autoGas,
  onChangeMode,
  onToggleAutoGas,
  onTouchInput,
}: TouchControlsProps) {
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const sliderPointerRef = useRef<number | null>(null);
  const [sliderVisual, setSliderVisual] = useState(0); // -1..1
  const [tiltStatus, setTiltStatus] = useState<'idle' | 'active' | 'denied'>('idle');

  // Auto-gas keeps throttle engaged continuously when toggled on
  useEffect(() => {
    if (!visible) return;
    if (autoGas) {
      onTouchInput({ throttle: true });
    }
    return () => {
      if (autoGas) onTouchInput({ throttle: false });
    };
  }, [autoGas, visible, onTouchInput]);

  // Clear analog steering when switching away from slider/tilt or hiding
  useEffect(() => {
    if (!visible || touchMode === 'buttons') {
      setSliderVisual(0);
      onTouchInput({ steerAnalog: 0 });
    }
  }, [touchMode, visible, onTouchInput]);

  // Gyroscope / DeviceOrientation Tilt Steering
  useEffect(() => {
    if (!visible || touchMode !== 'tilt') {
      setTiltStatus('idle');
      return;
    }

    const handleOrientation = (ev: DeviceOrientationEvent) => {
      // Handle portrait vs landscape screen orientation cleanly
      const angle = window.screen.orientation?.angle ?? 0;
      let rawDeg = 0;
      if (angle === 90) rawDeg = -(ev.beta ?? 0);
      else if (angle === -90 || angle === 270) rawDeg = ev.beta ?? 0;
      else rawDeg = ev.gamma ?? 0;

      // Deadzone of 3 deg, full lock at 28 deg
      const dead = 3;
      const maxDeg = 28;
      const abs = Math.abs(rawDeg);
      let norm = 0;
      if (abs > dead) {
        norm = Math.min(1, (abs - dead) / (maxDeg - dead));
        // Gentle quadratic response curve for smooth center steering
        norm = norm * (0.65 + norm * 0.35);
        norm *= Math.sign(-rawDeg); // left tilt -> +steerAnalog
      }
      setTiltStatus('active');
      setSliderVisual(-norm);
      onTouchInput({ steerAnalog: norm });
    };

    let attached = false;
    const attach = () => {
      window.addEventListener('deviceorientation', handleOrientation);
      attached = true;
    };

    const devOrient = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof devOrient.requestPermission === 'function') {
      devOrient
        .requestPermission()
        .then((res) => {
          if (res === 'granted') attach();
          else setTiltStatus('denied');
        })
        .catch(() => setTiltStatus('denied'));
    } else if ('DeviceOrientationEvent' in window) {
      attach();
    } else {
      setTiltStatus('denied');
    }

    return () => {
      if (attached) window.removeEventListener('deviceorientation', handleOrientation);
      onTouchInput({ steerAnalog: 0 });
    };
  }, [touchMode, visible, onTouchInput]);

  if (!visible) return null;

  const updateSliderFromClientX = (clientX: number) => {
    const el = sliderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const norm = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
    // Visual thumb moves right for right turn, steerAnalog is +1 for left turn
    setSliderVisual(norm);
    onTouchInput({ steerAnalog: -norm });
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2 [@media(max-height:460px)]:gap-1 safe-pad">
      {/* Compact control mode strip tucked right above bottom controls */}
      <div className="pointer-events-auto flex items-center justify-center gap-1.5 mb-0.5 [@media(max-height:460px)]:mb-0">
        <div
          className="flex items-center gap-0.5 rounded-lg p-0.5 border border-white/12"
          style={{ backgroundColor: 'rgba(10, 13, 20, 0.78)' }}
        >
          {(
            [
              { id: 'buttons', label: 'Arrows', icon: Hand },
              { id: 'slider', label: 'Slider', icon: SlidersHorizontal },
              { id: 'tilt', label: 'Tilt', icon: Smartphone },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeMode(id)}
              className={`min-h-[34px] [@media(max-height:460px)]:min-h-[28px] px-2.5 [@media(max-height:460px)]:px-2 py-1 [@media(max-height:460px)]:py-0.5 rounded-md text-[11px] [@media(max-height:460px)]:text-[10px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                touchMode === id
                  ? 'bg-amber-500 text-[#0b0e14]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 [@media(max-height:460px)]:w-3 [@media(max-height:460px)]:h-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleAutoGas}
          className={`min-h-[38px] [@media(max-height:460px)]:min-h-[32px] px-3 [@media(max-height:460px)]:px-2.5 py-1 [@media(max-height:460px)]:py-0.5 rounded-lg border text-[11px] [@media(max-height:460px)]:text-[10px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
            autoGas
              ? 'border-emerald-400/70 text-emerald-300'
              : 'border-white/12 text-white/70'
          }`}
          style={{ backgroundColor: autoGas ? 'rgba(16, 185, 129, 0.16)' : 'rgba(10, 13, 20, 0.78)' }}
        >
          <Gauge className="w-3.5 h-3.5 [@media(max-height:460px)]:w-3 [@media(max-height:460px)]:h-3" />
          <span>Auto Gas</span>
        </button>
      </div>

      {/* Main split-thumb control zone */}
      <div className="flex items-end justify-between gap-3 w-full">
        {/* LEFT THUMB: Steering (Buttons / Analog Slider / Tilt Indicator) */}
        <div className="pointer-events-auto flex items-end gap-2">
          {touchMode === 'buttons' && (
            <>
              <HoldButton
                label="Steer Left"
                baseClass="border-white/20 text-white"
                activeClass="border-amber-400 bg-amber-500/35 text-amber-200"
                className="w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] [@media(max-height:460px)]:w-[60px] [@media(max-height:460px)]:h-[60px]"
                onActiveChange={(active) => onTouchInput({ left: active })}
              >
                <ChevronLeft className="w-9 h-9 [@media(max-height:460px)]:w-7 [@media(max-height:460px)]:h-7" />
              </HoldButton>
              <HoldButton
                label="Steer Right"
                baseClass="border-white/20 text-white"
                activeClass="border-amber-400 bg-amber-500/35 text-amber-200"
                className="w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] [@media(max-height:460px)]:w-[60px] [@media(max-height:460px)]:h-[60px]"
                onActiveChange={(active) => onTouchInput({ right: active })}
              >
                <ChevronRight className="w-9 h-9 [@media(max-height:460px)]:w-7 [@media(max-height:460px)]:h-7" />
              </HoldButton>
            </>
          )}

          {touchMode === 'slider' && (
            <div
              ref={sliderRef}
              className="touch-pad relative w-[168px] sm:w-[208px] h-[66px] [@media(max-height:460px)]:w-[164px] [@media(max-height:460px)]:h-[56px] rounded-2xl border border-white/20 flex items-center justify-center px-3"
              style={{ backgroundColor: 'rgba(10, 13, 20, 0.78)' }}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                sliderPointerRef.current = e.pointerId;
                updateSliderFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (sliderPointerRef.current === e.pointerId) {
                  updateSliderFromClientX(e.clientX);
                }
              }}
              onPointerUp={(e) => {
                if (sliderPointerRef.current === e.pointerId) {
                  sliderPointerRef.current = null;
                  setSliderVisual(0);
                  onTouchInput({ steerAnalog: 0 });
                }
              }}
              onPointerCancel={() => {
                sliderPointerRef.current = null;
                setSliderVisual(0);
                onTouchInput({ steerAnalog: 0 });
              }}
            >
              {/* Track bar */}
              <div className="w-full h-1.5 rounded-full bg-white/18 relative">
                <div className="absolute left-1/2 -translate-x-1/2 -top-1 w-0.5 h-3.5 bg-white/40" />
              </div>
              {/* Analog thumb knob */}
              <div
                className="absolute w-12 h-12 rounded-full border-2 border-amber-400 bg-amber-500/35 flex items-center justify-center pointer-events-none"
                style={{
                  left: `calc(50% + ${sliderVisual * 36}%)`,
                  transform: 'translateX(-50%)',
                }}
              >
                <div className="w-2.5 h-2.5 rounded-full bg-amber-300" />
              </div>
            </div>
          )}

          {touchMode === 'tilt' && (
            <div
              className="px-3.5 h-[62px] rounded-2xl border border-white/18 flex flex-col items-center justify-center min-w-[144px]"
              style={{ backgroundColor: 'rgba(10, 13, 20, 0.78)' }}
            >
              <span className="text-[10px] text-white/60 mb-1">
                {tiltStatus === 'denied' ? 'Tilt unavailable — use Arrows' : 'Tilt device to steer'}
              </span>
              <div className="w-28 h-2 rounded-full bg-white/15 relative overflow-hidden">
                <div
                  className="absolute top-0 bottom-0 w-4 rounded-full bg-amber-400"
                  style={{
                    left: `calc(50% + ${sliderVisual * 42}% - 8px)`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* RIGHT THUMB: Nitro, Drift Handbrake, Brake/Reverse, Gas */}
        <div className="pointer-events-auto flex items-end gap-2 [@media(max-height:460px)]:gap-1.5">
          <div className="flex flex-col gap-2 [@media(max-height:460px)]:gap-1.5">
            <HoldButton
              label="NITRO"
              baseClass="border-sky-400/40 text-sky-300"
              activeClass="border-sky-300 bg-sky-500/40 text-white"
              className="w-[62px] h-[48px] sm:w-[68px] sm:h-[52px] [@media(max-height:460px)]:w-[56px] [@media(max-height:460px)]:h-[40px]"
              onActiveChange={(active) => onTouchInput({ nitro: active })}
            >
              <Flame className="w-5 h-5 [@media(max-height:460px)]:w-4 [@media(max-height:460px)]:h-4" />
            </HoldButton>
            <HoldButton
              label="DRIFT"
              sublabel="E-BRK"
              baseClass="border-amber-500/45 text-amber-300"
              activeClass="border-amber-300 bg-amber-500/40 text-white"
              className="w-[62px] h-[56px] sm:w-[68px] sm:h-[62px] [@media(max-height:460px)]:w-[56px] [@media(max-height:460px)]:h-[48px]"
              onActiveChange={(active) => onTouchInput({ handbrake: active })}
            />
          </div>

          <div className="flex flex-col gap-2 [@media(max-height:460px)]:gap-1.5">
            <HoldButton
              label="BRK"
              sublabel="REV"
              baseClass="border-red-400/40 text-red-300"
              activeClass="border-red-300 bg-red-500/40 text-white"
              className="w-[64px] h-[48px] sm:w-[70px] sm:h-[52px] [@media(max-height:460px)]:w-[58px] [@media(max-height:460px)]:h-[40px]"
              onActiveChange={(active) => onTouchInput({ brake: active })}
            />
            {!autoGas && (
              <HoldButton
                label="GAS"
                baseClass="border-emerald-400/50 text-emerald-300"
                activeClass="border-emerald-300 bg-emerald-500/45 text-white"
                className="w-[64px] h-[72px] sm:w-[70px] sm:h-[80px] [@media(max-height:460px)]:w-[58px] [@media(max-height:460px)]:h-[60px]"
                onActiveChange={(active) => onTouchInput({ throttle: active })}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
