import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from './game/GameEngine';
import {
  CAR_SPECS,
  DEFAULT_PHOTO_SETTINGS,
  DEFAULT_TUNING,
  type CarId,
  type GameMode,
  type GraphicsQuality,
  type HudSnapshot,
  type InputState,
  type PhotoSettings,
  type TimeOfDay,
  type TuningConfig,
  type WeatherMode,
} from './game/types';
import { TitleOverlay } from './components/TitleOverlay';
import { HudOverlay } from './components/HudOverlay';
import { TuningDock } from './components/TuningDock';
import { PauseFinishModal } from './components/PauseFinishModal';
import { PhotoModeOverlay } from './components/PhotoModeOverlay';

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
  const lastYRef = useRef(0);

  const [carId, setCarId] = useState<CarId>('rx7');
  const [mode, setMode] = useState<GameMode>('free');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('dusk');
  const [weather, setWeather] = useState<WeatherMode>(() => {
    try {
      const w = localStorage.getItem('touge_weather');
      if (w === 'clear' || w === 'misty' || w === 'rain' || w === 'storm') return w;
    } catch {
      // ignore
    }
    return 'clear';
  });
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() => {
    try {
      const q = localStorage.getItem('touge_quality');
      if (q === 'low' || q === 'medium' || q === 'high') return q;
    } catch {
      // ignore
    }
    return typeof window !== 'undefined' && (window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches)
      ? 'medium'
      : 'high';
  });
  const [tuning, setTuning] = useState<TuningConfig>(loadSavedTuning);
  const [garageOpen, setGarageOpen] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [photoSettings, setPhotoSettings] = useState<PhotoSettings>({ ...DEFAULT_PHOTO_SETTINGS });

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
    weather: 'clear',
    graphicsQuality: 'high',
    musicMuted: false,
    photoMode: false,
    inTunnel: false,
    rivalActive: false,
    rivalScore: 0,
    rivalGapMeters: 0,
    rivalX: 0,
    rivalZ: 0,
    tandemActive: false,
    battleResult: null,
  });

  const [bestFree, setBestFree] = useState(0);
  const [bestAttack, setBestAttack] = useState(0);
  const [bestBattle, setBestBattle] = useState(0);

  useEffect(() => {
    try {
      setBestFree(Number(localStorage.getItem('touge_best_free') || '0') || 0);
      setBestAttack(Number(localStorage.getItem('touge_best_attack') || '0') || 0);
      setBestBattle(Number(localStorage.getItem('touge_best_battle') || '0') || 0);
    } catch {
      // ignore
    }
  }, [hud.phase]);

  // Mount isolated Three.js engine once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const initialTuning = loadSavedTuning();
    const engine = new GameEngine(
      el,
      (snapshot) => {
        setHud(snapshot);
      },
      'rx7',
      () => setContextLost(true),
      initialTuning
    );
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
      if (e.code === 'KeyH' && !e.repeat && !hud.photoMode) {
        setGarageOpen((prev) => {
          const next = !prev;
          engineRef.current?.setGaragePreview(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.photoMode]);

  const handleSelectCar = useCallback((nextCar: CarId) => {
    setCarId(nextCar);
    engineRef.current?.setCar(nextCar);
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

  const handleChangeWeather = useCallback((w: WeatherMode) => {
    setWeather(w);
    engineRef.current?.setWeather(w);
  }, []);

  const handleChangeQuality = useCallback((q: GraphicsQuality) => {
    setGraphicsQuality(q);
    engineRef.current?.setGraphicsQuality(q);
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

  const handleEnterPhoto = useCallback(() => {
    setGarageOpen(false);
    engineRef.current?.setGaragePreview(false);
    const defaultExp = timeOfDay === 'dusk' ? 1.12 : timeOfDay === 'midnight' ? 1.08 : 1.06;
    const defaultBloom = timeOfDay === 'midnight' ? 0.62 : timeOfDay === 'dusk' ? 0.44 : 0.28;
    setPhotoSettings({ ...DEFAULT_PHOTO_SETTINGS, exposure: defaultExp, bloom: defaultBloom });
    engineRef.current?.enterPhotoMode();
  }, [timeOfDay]);

  const handleExitPhoto = useCallback(() => {
    engineRef.current?.exitPhotoMode();
  }, []);

  const handleChangePhotoSettings = useCallback((partial: Partial<PhotoSettings>) => {
    setPhotoSettings((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updatePhotoSettings(partial);
      return next;
    });
  }, []);

  const handleCapturePhoto = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const dataUrl = engine.capturePhotoDataUrl();
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `touge-${carId}-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      // Ignore canvas readback errors gracefully
    }
  }, [carId]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!garageOpen && hud.phase !== 'title' && !hud.photoMode) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return;
    draggingRef.current = true;
    lastXRef.current = e.clientX;
    lastYRef.current = e.clientY;
  };
  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - lastXRef.current;
    const dy = e.clientY - lastYRef.current;
    lastXRef.current = e.clientX;
    lastYRef.current = e.clientY;
    if (hud.photoMode) {
      engineRef.current?.adjustPhotoCamera(dx, dy, 0);
    } else {
      engineRef.current?.rotateOrbit(dx);
    }
  };
  const handlePointerUp = () => {
    draggingRef.current = false;
  };
  const handleWheel = (e: React.WheelEvent) => {
    if (!hud.photoMode) return;
    engineRef.current?.adjustPhotoCamera(0, 0, e.deltaY);
  };

  const mapCoord: [number, number] = engineRef.current
    ? engineRef.current.getMinimapCoord(hud.carX, hud.carZ)
    : [0, 0];
  const rivalMapCoord: [number, number] | null =
    engineRef.current && hud.rivalActive
      ? engineRef.current.getMinimapCoord(hud.rivalX, hud.rivalZ)
      : null;

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#080a0f]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onWheel={handleWheel}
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
          weather={weather}
          graphicsQuality={graphicsQuality}
          bestScoreFree={bestFree}
          bestScoreAttack={bestAttack}
          bestScoreBattle={bestBattle}
          onSelectCar={handleSelectCar}
          onSelectMode={setMode}
          onSelectTime={handleChangeTime}
          onSelectWeather={handleChangeWeather}
          onSelectQuality={handleChangeQuality}
          onStart={handleStart}
          onOpenGarage={() => {
            setGarageOpen(true);
            engineRef.current?.setGaragePreview(true);
          }}
        />
      )}

      {/* Active HUD */}
      {hud.phase === 'playing' && !hud.photoMode && (
        <HudOverlay
          hud={hud}
          garageOpen={garageOpen}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onToggleMusic={() => engineRef.current?.toggleMusicMute()}
          onEnterPhoto={handleEnterPhoto}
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
          rivalMapCoord={rivalMapCoord}
        />
      )}

      {/* Photo Mode Studio Overlay */}
      {hud.photoMode && (
        <PhotoModeOverlay
          settings={photoSettings}
          timeOfDay={timeOfDay}
          weather={weather}
          onChangeSettings={handleChangePhotoSettings}
          onChangeTime={handleChangeTime}
          onChangeWeather={handleChangeWeather}
          onResetCamera={() => engineRef.current?.resetPhotoCamera()}
          onCapture={handleCapturePhoto}
          onExit={handleExitPhoto}
        />
      )}

      {/* Collapsible Live Tuning & Customization Garage Dock */}
      {((hud.phase === 'playing' && !hud.photoMode) || garageOpen) && (
        <TuningDock
          open={garageOpen}
          onToggle={handleToggleGarage}
          tuning={tuning}
          carId={carId}
          timeOfDay={timeOfDay}
          weather={weather}
          graphicsQuality={graphicsQuality}
          onChangeTuning={handleChangeTuning}
          onChangeCar={handleSelectCar}
          onChangeTime={handleChangeTime}
          onChangeWeather={handleChangeWeather}
          onChangeQuality={handleChangeQuality}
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
