export type CarId = 'rx7' | 'r34' | 'ae86';
export type WingStyle = 'stock' | 'ducktail' | 'gt';
export type TimeOfDay = 'dusk' | 'midnight' | 'dawn';
export type WeatherMode = 'clear' | 'misty' | 'rain' | 'storm';
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type PhotoFilter = 'none' | 'tokyo_night' | 'film_90s' | 'golden' | 'noir' | 'cyber';
export type GameMode = 'free' | 'attack' | 'battle';
export type GamePhase = 'title' | 'playing' | 'paused' | 'finished';
export type CameraMode = 'drift' | 'chase' | 'hood' | 'orbit';

export interface PhotoSettings {
  fov: number;        // 28 - 88 deg
  rollDeg: number;    // -22 - 22 deg
  exposure: number;   // 0.65 - 1.7
  bloom: number;      // 0 - 1.4
  filter: PhotoFilter;
}

export const DEFAULT_PHOTO_SETTINGS: PhotoSettings = {
  fov: 46,
  rollDeg: 0,
  exposure: 1.08,
  bloom: 0.5,
  filter: 'none',
};

export type PaintFinish = 'gloss' | 'metallic' | 'matte' | 'carbon' | 'forged' | 'satin';
export type LiveryStyle = 'clean' | 'stripes' | 'rising_sun' | 'fuji_split' | 'sakura' | 'drift_spec' | 'camo';
export type HoodStyle = 'stock' | 'carbon' | 'vented';
export type ExhaustStyle = 'twin' | 'quad' | 'blast';
export type SplitterStyle = 'street' | 'race';
export type WheelStyle = '5spoke' | 'mesh' | 'turbofan';
export type WindowTint = 'light' | 'dark' | 'amber';

export interface TuningConfig {
  horsepower: number;       // 300 - 950
  tireGrip: number;         // 0.25 (slippery drift) - 1.0 (grippy)
  driftAssist: number;      // 0.0 (raw sim) - 1.0 (smooth arcade hero)
  diffLock: number;         // 0.3 - 1.0 (LSD rear lock)
  steeringAngle: number;    // 36 - 68 deg (angle kit)
  turboBoost: number;       // 0.6 - 1.6 bar
  rideHeight: number;       // -0.14 (slammed) to 0.06 (rally)
  camber: number;           // 0 to 12 degrees negative
  suspensionStiff: number;  // 0.3 - 1.0
  gearRatio: number;        // 0.7 (top speed) - 1.3 (snappy accel)
  brakeBias: number;        // 0.2 (rear lock) - 0.8 (front bite)
  paintColor: string;
  accentColor: string;
  paintFinish: PaintFinish;
  livery: LiveryStyle;
  rimFinish: 'silver' | 'bronze' | 'gold' | 'gunmetal' | 'white';
  wheelStyle: WheelStyle;
  hoodStyle: HoodStyle;
  wingStyle: WingStyle;
  exhaustStyle: ExhaustStyle;
  splitterStyle: SplitterStyle;
  windowTint: WindowTint;
  underglow: string;        // 'off' or hex
}

export interface CarSpec {
  id: CarId;
  name: string;
  chassisCode: string;
  tagline: string;
  drivetrain: string;
  engineLabel: string;
  baseWeight: number;
  baseHp: number;
  redline: number;
  defaultPaint: string;
  secondaryPaint?: string;
  defaultRim: TuningConfig['rimFinish'];
  defaultWing: WingStyle;
  wheelBase: number;
  trackWidth: number;
  length: number;
  width: number;
  height: number;
  soundProfile: 'rotary' | 'inline6' | 'twincam';
}

export const CAR_SPECS: Record<CarId, CarSpec> = {
  rx7: {
    id: 'rx7',
    name: 'Apex FD-3S',
    chassisCode: 'FD3S Rotary',
    tagline: 'Razor-sharp wedge balance built for linked hairpins.',
    drivetrain: 'FR · Twin-Turbo',
    engineLabel: '1.3L Twin-Rotor',
    baseWeight: 1260,
    baseHp: 560,
    redline: 8800,
    defaultPaint: '#f5b800',
    defaultRim: 'bronze',
    defaultWing: 'gt',
    wheelBase: 2.52,
    trackWidth: 1.62,
    length: 4.35,
    width: 1.92,
    height: 1.19,
    soundProfile: 'rotary',
  },
  r34: {
    id: 'r34',
    name: 'Kuro BNR-34',
    chassisCode: 'BNR34 V-Spec',
    tagline: 'High-power widebody brute with relentless exit thrust.',
    drivetrain: 'ATTESA · Drift Split',
    engineLabel: '2.8L Twin-Turbo I6',
    baseWeight: 1520,
    baseHp: 740,
    redline: 8200,
    defaultPaint: '#1b5fd1',
    defaultRim: 'gold',
    defaultWing: 'gt',
    wheelBase: 2.66,
    trackWidth: 1.68,
    length: 4.6,
    width: 1.96,
    height: 1.28,
    soundProfile: 'inline6',
  },
  ae86: {
    id: 'ae86',
    name: 'Hachiroku GT',
    chassisCode: 'AE86 Trueno',
    tagline: 'Featherweight panda icon that snaps into zero-effort slides.',
    drivetrain: 'FR · Lightweight',
    engineLabel: '1.6L High-Rev 4A',
    baseWeight: 960,
    baseHp: 420,
    redline: 9200,
    defaultPaint: '#f2f4f7',
    secondaryPaint: '#14171d',
    defaultRim: 'gunmetal',
    defaultWing: 'ducktail',
    wheelBase: 2.42,
    trackWidth: 1.54,
    length: 4.18,
    width: 1.82,
    height: 1.27,
    soundProfile: 'twincam',
  },
};

export const PAINT_SWATCHES: { name: string; hex: string }[] = [
  { name: 'Sunburst', hex: '#f5b800' },
  { name: 'Bayside Blue', hex: '#1b5fd1' },
  { name: 'Crimson Red', hex: '#c81f2d' },
  { name: 'Pearl White', hex: '#f2f4f7' },
  { name: 'Midnight Jade', hex: '#1f7a68' },
  { name: 'Obsidian', hex: '#191d26' },
  { name: 'Sakura Rose', hex: '#d94d78' },
  { name: 'Sunset Copper', hex: '#d45a1c' },
];

export const UNDERGLOW_SWATCHES: { name: string; hex: string }[] = [
  { name: 'Off', hex: 'off' },
  { name: 'Amber', hex: '#ff9500' },
  { name: 'Cyan', hex: '#00d8ff' },
  { name: 'Cherry', hex: '#ff2e6a' },
  { name: 'Emerald', hex: '#00e68a' },
  { name: 'Violet', hex: '#a855f7' },
];

export const ACCENT_SWATCHES: { name: string; hex: string }[] = [
  { name: 'Pure White', hex: '#f8fafc' },
  { name: 'Obsidian', hex: '#14171d' },
  { name: 'Racing Red', hex: '#dc2626' },
  { name: 'Gold Foil', hex: '#f5b800' },
  { name: 'Electric Cyan', hex: '#0ea5e9' },
  { name: 'Sakura Pink', hex: '#f472b6' },
];

export const DEFAULT_TUNING: TuningConfig = {
  horsepower: 620,
  tireGrip: 0.5,
  driftAssist: 0.78,
  diffLock: 0.82,
  steeringAngle: 56,
  turboBoost: 1.15,
  rideHeight: -0.05,
  camber: 5.5,
  suspensionStiff: 0.72,
  gearRatio: 1.04,
  brakeBias: 0.42,
  paintColor: '#f5b800',
  accentColor: '#14171d',
  paintFinish: 'metallic',
  livery: 'drift_spec',
  rimFinish: 'bronze',
  wheelStyle: '5spoke',
  hoodStyle: 'carbon',
  wingStyle: 'gt',
  exhaustStyle: 'twin',
  splitterStyle: 'race',
  windowTint: 'dark',
  underglow: '#ff9500',
};

export const TUNING_PRESETS: Record<string, { label: string; desc: string; values: Partial<TuningConfig> }> = {
  touge: {
    label: 'Touge Balance',
    desc: 'Snappy transitions, predictable angle.',
    values: { horsepower: 620, tireGrip: 0.5, driftAssist: 0.78, diffLock: 0.82, steeringAngle: 56, turboBoost: 1.15, rideHeight: -0.05, camber: 5.5, suspensionStiff: 0.72, gearRatio: 1.04, brakeBias: 0.42, livery: 'drift_spec', paintFinish: 'metallic' },
  },
  angle: {
    label: 'Angle Monster',
    desc: 'Huge 65° smoky slides, effortless holds.',
    values: { horsepower: 840, tireGrip: 0.34, driftAssist: 0.9, diffLock: 0.95, steeringAngle: 66, turboBoost: 1.48, rideHeight: -0.1, camber: 8.5, suspensionStiff: 0.85, gearRatio: 1.16, brakeBias: 0.32, livery: 'rising_sun', paintFinish: 'gloss', hoodStyle: 'vented', wingStyle: 'gt', exhaustStyle: 'blast' },
  },
  grip: {
    label: 'Grip Attack',
    desc: 'High apex speed with controlled slip.',
    values: { horsepower: 780, tireGrip: 0.82, driftAssist: 0.38, diffLock: 0.55, steeringAngle: 42, turboBoost: 1.3, rideHeight: -0.04, camber: 3.0, suspensionStiff: 0.92, gearRatio: 0.92, brakeBias: 0.58, livery: 'stripes', paintFinish: 'metallic', wheelStyle: 'turbofan', splitterStyle: 'race' },
  },
  stance: {
    label: 'Stance Show',
    desc: 'Slammed chassis, deep camber, smooth flow.',
    values: { horsepower: 540, tireGrip: 0.46, driftAssist: 0.82, diffLock: 0.78, steeringAngle: 54, turboBoost: 1.0, rideHeight: -0.13, camber: 11.5, suspensionStiff: 0.95, gearRatio: 0.96, brakeBias: 0.4, livery: 'sakura', paintFinish: 'satin', wheelStyle: 'mesh', exhaustStyle: 'quad' },
  },
};

export interface HudSnapshot {
  speedKmh: number;
  rpmNorm: number;        // 0..1
  gear: number;           // -1 (R), 1..6
  slipAngleDeg: number;   // signed -90..90
  isDrifting: boolean;
  driftScoreCurrent: number;
  driftMultiplier: number;
  driftChainTimer: number; // 0..1 remaining before banking
  totalScore: number;
  bestScore: number;
  comboCount: number;
  maxDriftAngle: number;
  longestDriftScore: number;
  nitro: number;          // 0..1
  isNitroActive: boolean;
  zoneName: string;
  lapNumber: number;
  timeRemaining: number;  // for attack mode
  mode: GameMode;
  phase: GamePhase;
  cameraMode: CameraMode;
  muted: boolean;
  carX: number;
  carZ: number;
  carHeading: number;
  minimapTrack: [number, number][]; // normalized -1..1
  clipBonusFlash: string | null;
  progress: number;       // 0..1 along track
  wallHitFlash: number;   // 0..1
  weather: WeatherMode;
  graphicsQuality: GraphicsQuality;
  musicMuted: boolean;
  photoMode: boolean;
  inTunnel: boolean;
  rivalActive: boolean;
  rivalScore: number;
  rivalGapMeters: number; // positive = player leads
  rivalX: number;
  rivalZ: number;
  tandemActive: boolean;
  battleResult: 'win' | 'lose' | 'draw' | null;
}

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  nitro: boolean;
  steerAnalog: number; // -1..1 for touch
}

export function getDriftMedal(score: number): { label: string; color: string } {
  if (score >= 95000) return { label: 'Drift Legend', color: '#f5b800' };
  if (score >= 55000) return { label: 'Gold', color: '#fbbf24' };
  if (score >= 28000) return { label: 'Silver', color: '#cbd5e1' };
  if (score >= 12000) return { label: 'Bronze', color: '#d97706' };
  return { label: 'Run Complete', color: '#94a3b8' };
}
