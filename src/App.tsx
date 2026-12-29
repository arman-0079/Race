import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameEngine } from './game/GameEngine';
import {
  GRAPHICS_PRESETS,
  loadGraphicsSettings,
  saveGraphicsSettings,
  type GraphicsSettings,
  type PerformanceTelemetry,
} from './game/graphicsSettings';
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
import { GraphicsSettingsModal } from './components/GraphicsSettingsModal';
import { RotateLandscapePrompt } from './components/RotateLandscapePrompt';
import {
  enterFullscreenAndLandscape,
  isFullscreenActive,
  isMobileDevice,
  isPortraitViewport,
  toggleFullscreenLandscape,
} from './utils/mobileViewport';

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
  const [graphicsSettings, setGraphicsSettings] = useState<GraphicsSettings>(loadGraphicsSettings);
  const graphicsQuality: GraphicsQuality =
    graphicsSettings.preset === 'custom' ? 'high' : graphicsSettings.preset;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [telemetry, setTelemetry] = useState<PerformanceTelemetry | null>(null);
  const [tuning, setTuning] = useState<TuningConfig>(loadSavedTuning);
  const [garageOpen, setGarageOpen] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [photoSettings, setPhotoSettings] = useState<PhotoSettings>({ ...DEFAULT_PHOTO_SETTINGS });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(isFullscreenActive);
  const [isMobile, setIsMobile] = useState<boolean>(isMobileDevice);
  const [isPortrait, setIsPortrait] = useState<boolean>(isPortraitViewport);
  const [rotateDismissed, setRotateDismissed] = useState(false);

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
      if (e.code === 'KeyH' && !e.repeat && !hud.photoMode && !settingsOpen) {
        setGarageOpen((prev) => {
          const next = !prev;
          engineRef.current?.setGaragePreview(next);
          return next;
        });
      } else if (e.code === 'Escape' && settingsOpen) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.photoMode, settingsOpen]);

  // Track fullscreen, mobile, and portrait/landscape orientation changes
  useEffect(() => {
    let t1 = 0;
    let t2 = 0;
    const syncViewportState = () => {
      setIsFullscreen(isFullscreenActive());
      setIsMobile(isMobileDevice());
      setIsPortrait(isPortraitViewport());
    };
    const onOrientationChange = () => {
      syncViewportState();
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      t1 = window.setTimeout(syncViewportState, 120);
      t2 = window.setTimeout(syncViewportState, 320);
    };

    syncViewportState();
    window.addEventListener('resize', syncViewportState);
    window.addEventListener('orientationchange', onOrientationChange);
    document.addEventListener('fullscreenchange', syncViewportState);
    document.addEventListener('webkitfullscreenchange', syncViewportState);
    window.visualViewport?.addEventListener('resize', syncViewportState);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', syncViewportState);
      window.removeEventListener('orientationchange', onOrientationChange);
      document.removeEventListener('fullscreenchange', syncViewportState);
      document.removeEventListener('webkitfullscreenchange', syncViewportState);
      window.visualViewport?.removeEventListener('resize', syncViewportState);
    };
  }, []);

  // Poll performance telemetry ONLY while Graphics Settings modal is open
  useEffect(() => {
    if (!settingsOpen) return;
    const sample = () => {
      if (engineRef.current) {
        setTelemetry(engineRef.current.getPerformanceTelemetry());
      }
    };
    sample();
    const id = window.setInterval(sample, 500);
    return () => window.clearInterval(id);
  }, [settingsOpen]);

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

  const handleChangeGraphicsSettings = useCallback((next: GraphicsSettings) => {
    setGraphicsSettings(next);
    saveGraphicsSettings(next);
    engineRef.current?.setGraphicsSettings(next);
  }, []);

  const handleApplyGraphicsPreset = useCallback((q: GraphicsQuality) => {
    const next: GraphicsSettings = { ...GRAPHICS_PRESETS[q] };
    setGraphicsSettings(next);
    saveGraphicsSettings(next);
    engineRef.current?.setGraphicsSettings(next);
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const handleOpenGarage = useCallback(() => {
    setGarageOpen(true);
    engineRef.current?.setGaragePreview(true);
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleToggleMusic = useCallback(() => {
    engineRef.current?.toggleMusicMute();
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleResetCar = useCallback(() => {
    engineRef.current?.resetCarOnTrack();
  }, []);

  const handlePause = useCallback(() => {
    setGarageOpen(false);
    engineRef.current?.setGaragePreview(false);
    engineRef.current?.setPhase('paused');
  }, []);

  const handleResetPhotoCamera = useCallback(() => {
    engineRef.current?.resetPhotoCamera();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.setPhase('playing');
  }, []);

  const handleRestart = useCallback(() => {
    engineRef.current?.startRace(mode);
  }, [mode]);

  const handleTitle = useCallback(() => {
    setGarageOpen(false);
    engineRef.current?.setGaragePreview(false);
    engineRef.current?.setPhase('title');
  }, []);

  const handleToggleGarage = useCallback(() => {
    setGarageOpen((prev) => {
      const next = !prev;
      engineRef.current?.setGaragePreview(next);
      return next;
    });
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    void toggleFullscreenLandscape().then((active) => {
      setIsFullscreen(active);
      setIsPortrait(isPortraitViewport());
    });
  }, []);

  const handleEnterFullscreenFromPrompt = useCallback(() => {
    void enterFullscreenAndLandscape().then((active) => {
      setIsFullscreen(active);
      const stillPortrait = isPortraitViewport();
      setIsPortrait(stillPortrait);
      if (stillPortrait && active) {
        // Browser entered fullscreen but blocked orientation lock (e.g. iOS Safari)
        setRotateDismissed(false);
      }
    });
  }, []);

  const handleDismissRotate = useCallback(() => {
    setRotateDismissed(true);
  }, []);

  const handleStart = useCallback(() => {
    setGarageOpen(false);
    engineRef.current?.setGaragePreview(false);
    if (isMobileDevice()) {
      void enterFullscreenAndLandscape().then((active) => {
        setIsFullscreen(active);
        setIsPortrait(isPortraitViewport());
      });
    }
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

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (settingsOpen) return;
    if (!garageOpen && hud.phase !== 'title' && !hud.photoMode) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return;
    draggingRef.current = true;
    lastXRef.current = e.clientX;
    lastYRef.current = e.clientY;
  }, [settingsOpen, garageOpen, hud.phase, hud.photoMode]);
  const handlePointerMove = useCallback((e: React.PointerEvent) => {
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
  }, [hud.photoMode]);
  const handlePointerUp = useCallback(() => {
    draggingRef.current = false;
  }, []);
  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (!hud.photoMode || settingsOpen) return;
    engineRef.current?.adjustPhotoCamera(0, 0, e.deltaY);
  }, [hud.photoMode, settingsOpen]);

  const mapCoord: [number, number] = useMemo(
    () => (engineRef.current ? engineRef.current.getMinimapCoord(hud.carX, hud.carZ) : [0, 0]),
    [hud.carX, hud.carZ]
  );
  const rivalMapCoord: [number, number] | null = useMemo(
    () =>
      engineRef.current && hud.rivalActive
        ? engineRef.current.getMinimapCoord(hud.rivalX, hud.rivalZ)
        : null,
    [hud.rivalActive, hud.rivalX, hud.rivalZ]
  );

  return (
    <div
      className="relative w-screen h-screen h-[100dvh] overflow-hidden bg-[#080a0f]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onWheel={handleWheel}
    >
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="webgl-mount absolute inset-0 w-full h-full" />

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
          isFullscreen={isFullscreen}
          bestScoreFree={bestFree}
          bestScoreAttack={bestAttack}
          bestScoreBattle={bestBattle}
          onSelectCar={handleSelectCar}
          onSelectMode={setMode}
          onSelectTime={handleChangeTime}
          onSelectWeather={handleChangeWeather}
          onSelectQuality={handleApplyGraphicsPreset}
          onStart={handleStart}
          onOpenGarage={handleOpenGarage}
          onOpenSettings={handleOpenSettings}
          onToggleFullscreen={handleToggleFullscreen}
        />
      )}

      {/* Active HUD */}
      {hud.phase === 'playing' && !hud.photoMode && (
        <HudOverlay
          hud={hud}
          garageOpen={garageOpen}
          isFullscreen={isFullscreen}
          onToggleMute={handleToggleMute}
          onToggleMusic={handleToggleMusic}
          onEnterPhoto={handleEnterPhoto}
          onCycleCamera={handleCycleCamera}
          onToggleGarage={handleToggleGarage}
          onResetCar={handleResetCar}
          onPause={handlePause}
          onOpenSettings={handleOpenSettings}
          onToggleFullscreen={handleToggleFullscreen}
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
          onResetCamera={handleResetPhotoCamera}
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
          onChangeQuality={handleApplyGraphicsPreset}
        />
      )}

      {/* Pause / Finish Modal */}
      {(hud.phase === 'paused' || hud.phase === 'finished') && (
        <PauseFinishModal
          hud={hud}
          onResume={handleResume}
          onRestart={handleRestart}
          onTitle={handleTitle}
          onOpenSettings={handleOpenSettings}
        />
      )}

      {/* Advanced Graphics & Adaptive Performance Settings Modal */}
      {settingsOpen && (
        <GraphicsSettingsModal
          settings={graphicsSettings}
          telemetry={telemetry}
          onChange={handleChangeGraphicsSettings}
          onApplyPreset={handleApplyGraphicsPreset}
          onClose={handleCloseSettings}
        />
      )}

      {/* Non-blocking mobile portrait rotate-to-landscape prompt */}
      {isMobile && isPortrait && !rotateDismissed && !settingsOpen && !hud.photoMode && (
        <RotateLandscapePrompt
          onEnterFullscreen={handleEnterFullscreenFromPrompt}
          onDismiss={handleDismissRotate}
        />
      )}
    </div>
  );
}
