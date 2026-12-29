import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from './game/GameEngine';
import {
  CAR_SPECS,
  DEFAULT_TUNING,
  type CarId,
  type GameMode,
  type HudSnapshot,
  type InputState,
  type TimeOfDay,
  type TuningConfig,
} from './game/types';
import { TitleOverlay } from './components/TitleOverlay';
import { HudOverlay } from './components/HudOverlay';
import { TuningDock } from './components/TuningDock';
import { PauseFinishModal } from './components/PauseFinishModal';

function loadSavedTuning(): TuningConfig {
  try {
    const raw = localStorage.getItem('touge_tuning_v1');
    if (!raw) return { ...DEFAULT_TUNING };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_TUNING, ...parsed };
  } catch {
    return { ...DEFAULT_TUNING };
  }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const draggingRef = useRef(false);
  const lastXRef = useRef(0);

  const [carId, setCarId] = useState<CarId>('rx7');
  const [mode, setMode] = useState<GameMode>('free');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('dusk');
  const [tuning, setTuning] = useState<TuningConfig>(loadSavedTuning);
  const [garageOpen, setGarageOpen] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const [hud, setHud] = useState<HudSnapshot>({
    speedKmh: 0,
    rpmNorm: 0.14,
    gear: 1,
    slipAngleDeg: 0,
    isDrifting: false,
    driftScoreCurrent: 0,
    driftMultiplier: 1,
    driftChainTimer: 0,
    totalScore: 0,
    bestScore: 0,
    comboCount: 0,
    maxDriftAngle: 0,
    longestDriftScore: 0,
    nitro: 1,
    isNitroActive: false,
    zoneName: 'Torii Shrine Straight',
    lapNumber: 1,
    timeRemaining: 120,
    mode: 'free',
    phase: 'title',
    cameraMode: 'drift',
    muted: false,
    carX: 0,
    carZ: 0,
    carHeading: 0,
    minimapTrack: [],
    clipBonusFlash: null,
    progress: 0,
    wallHitFlash: 0,
  });

  const [bestFree, setBestFree] = useState(0);
  const [bestAttack, setBestAttack] = useState(0);

  useEffect(() => {
    try {
      setBestFree(Number(localStorage.getItem('touge_best_free') || '0') || 0);
      setBestAttack(Number(localStorage.getItem('touge_best_attack') || '0') || 0);
    } catch {
      // ignore
    }
  }, [hud.phase]);

  // Mount isolated Three.js engine once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new GameEngine(
      el,
      (snapshot) => {
        setHud(snapshot);
      },
      'rx7',
      () => setContextLost(true)
    );
    engine.updateTuning(loadSavedTuning());
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keyboard shortcut H to toggle tuning garage
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'KeyH' && !e.repeat) {
        setGarageOpen((prev) => {
          const next = !prev;
          engineRef.current?.setGaragePreview(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSelectCar = useCallback((nextCar: CarId) => {
    setCarId(nextCar);
    engineRef.current?.setCar(nextCar);
    // Apply signature default paint/wing/rim of the chosen icon while preserving custom performance tweaks
    const spec = CAR_SPECS[nextCar];
    setTuning((prev) => {
      const updated: TuningConfig = {
        ...prev,
        paintColor: spec.defaultPaint,
        accentColor: spec.secondaryPaint ?? prev.accentColor,
        rimFinish: spec.defaultRim,
        wingStyle: spec.defaultWing,
      };
      engineRef.current?.updateTuning(updated);
      try {
        localStorage.setItem('touge_tuning_v1', JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  }, []);

  const handleChangeTuning = useCallback((next: TuningConfig) => {
    setTuning(next);
    engineRef.current?.updateTuning(next);
    try {
      localStorage.setItem('touge_tuning_v1', JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const handleChangeTime = useCallback((tod: TimeOfDay) => {
    setTimeOfDay(tod);
    engineRef.current?.setTimeOfDay(tod);
  }, []);

  const handleToggleGarage = useCallback(() => {
    setGarageOpen((prev) => {
      const next = !prev;
      engineRef.current?.setGaragePreview(next);
      return next;
    });
  }, []);

  const handleStart = useCallback(() => {
    setGarageOpen(false);
    engineRef.current?.setGaragePreview(false);
    engineRef.current?.startRace(mode);
  }, [mode]);

  const handleTouchInput = useCallback((partial: Partial<InputState>) => {
    engineRef.current?.setTouchInput(partial);
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!garageOpen && hud.phase !== 'title') return;
    draggingRef.current = true;
    lastXRef.current = e.clientX;
  };
  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - lastXRef.current;
    lastXRef.current = e.clientX;
    engineRef.current?.rotateOrbit(dx);
  };
  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const mapCoord: [number, number] = engineRef.current
    ? engineRef.current.getMinimapCoord(hud.carX, hud.carZ)
    : [0, 0];

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#080a0f]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Context lost graceful fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080a0f] text-white p-6 text-center">
          <div className="max-w-sm">
            <h2 className="font-display text-2xl font-bold mb-2">Graphics Context Lost</h2>
            <p className="text-sm text-white/70 mb-4">
              Your browser reset the 3D renderer. Reload to continue drifting.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-amber-500 text-[#0b0e14] font-bold text-sm cursor-pointer"
            >
              Reload Game
            </button>
          </div>
        </div>
      )}

      {/* Title Screen */}
      {hud.phase === 'title' && !garageOpen && (
        <TitleOverlay
          selectedCar={carId}
          selectedMode={mode}
          timeOfDay={timeOfDay}
          bestScoreFree={bestFree}
          bestScoreAttack={bestAttack}
          onSelectCar={handleSelectCar}
          onSelectMode={setMode}
          onSelectTime={handleChangeTime}
          onStart={handleStart}
          onOpenGarage={() => {
            setGarageOpen(true);
            engineRef.current?.setGaragePreview(true);
          }}
        />
      )}

      {/* Active HUD */}
      {hud.phase === 'playing' && (
        <HudOverlay
          hud={hud}
          garageOpen={garageOpen}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onToggleGarage={handleToggleGarage}
          onResetCar={() => engineRef.current?.resetCarOnTrack()}
          onPause={() => {
            setGarageOpen(false);
            engineRef.current?.setGaragePreview(false);
            engineRef.current?.setPhase('paused');
          }}
          onTouchInput={handleTouchInput}
          mapCoord={mapCoord}
        />
      )}

      {/* Collapsible Live Tuning & Customization Garage Dock */}
      {(hud.phase === 'playing' || garageOpen) && (
        <TuningDock
          open={garageOpen}
          onToggle={handleToggleGarage}
          tuning={tuning}
          carId={carId}
          timeOfDay={timeOfDay}
          onChangeTuning={handleChangeTuning}
          onChangeCar={handleSelectCar}
          onChangeTime={handleChangeTime}
        />
      )}

      {/* Pause / Finish Modal */}
      {(hud.phase === 'paused' || hud.phase === 'finished') && (
        <PauseFinishModal
          hud={hud}
          onResume={() => engineRef.current?.setPhase('playing')}
          onRestart={() => engineRef.current?.startRace(mode)}
          onTitle={() => {
            setGarageOpen(false);
            engineRef.current?.setGaragePreview(false);
            engineRef.current?.setPhase('title');
          }}
        />
      )}
    </div>
  );
}
