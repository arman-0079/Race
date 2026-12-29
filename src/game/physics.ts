import * as THREE from 'three';
import type { CarSpec, InputState, TuningConfig } from './types';
import type { TougeTrack } from './track';

export type RoadSurfaceType = 'asphalt' | 'curb' | 'shoulder' | 'tunnel';

export interface DriftPhysicsState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  heading: number;          // radians, 0 faces -Z
  angularVel: number;       // yaw rad/s
  steerVisual: number;      // radians (front wheel visual angle)
  bodyPitch: number;
  bodyRoll: number;
  chassisHeave: number;     // meters (dynamic vertical suspension travel)
  airHeight: number;        // meters (airborne chassis height above road surface)
  wheelComp: [number, number, number, number]; // FL, FR, RL, RR suspension compression (m, negative = droop)
  wheelLoad: [number, number, number, number]; // FL, FR, RL, RR normalized vertical tire load (1.0 = static)
  wheelGrounded: [boolean, boolean, boolean, boolean];
  wheelOmega: [number, number, number, number]; // FL, FR, RL, RR angular velocity (rad/s)
  wheelSurface: [RoadSurfaceType, RoadSurfaceType, RoadSurfaceType, RoadSurfaceType];
  brakeHeat: [number, number, number, number]; // FL, FR, RL, RR rotor glow heat (0..1)
  chassisVib: number;       // 0..1 subtle high-speed/curb vibration
  longAccel: number;        // m/s^2 smoothed longitudinal acceleration
  latAccel: number;         // m/s^2 smoothed lateral acceleration
  absActive: boolean;
  surfaceType: RoadSurfaceType;
  surfaceGrip: number;      // effective surface friction multiplier
  speedMs: number;
  speedKmh: number;
  vForward: number;
  vLateral: number;
  slipAngleRad: number;
  slipAngleDeg: number;
  slipRatio: number;        // 0..1 for smoke/audio
  gear: number;             // -1, 1..6
  rpmNorm: number;          // 0..1
  shiftCutTimer: number;    // brief torque cut during upshift
  nitro: number;            // 0..1
  isNitroActive: boolean;
  isDrifting: boolean;
  driftScoreCurrent: number;
  driftMultiplier: number;
  driftChainTimer: number;  // 0..1 remaining
  totalScore: number;
  comboCount: number;
  maxDriftAngle: number;
  longestDriftScore: number;
  lastDriftSign: number;
  trackIndex: number;
  progress: number;
  lapNumber: number;
  zoneName: string;
  backfirePulse: number;    // 0..1
  wallHitStrength: number;  // 0..1
  wallHitPoint: THREE.Vector3;
  clipBonusFlash: string | null;
  clipFlashTimer: number;
  hitstopTimer: number;
  justBankedScore: number;
}

// Realistic Japanese 6-speed close-ratio manual gearbox ratios
const GEAR_RATIOS = [0, 3.48, 2.38, 1.72, 1.32, 1.04, 0.84];
const FINAL_DRIVE_BASE = 3.92;
const WHEEL_RADIUS_DEFAULT = 0.34;
const CG_HEIGHT = 0.48; // Low sports coupe center of gravity (meters)

/**
 * Evaluates normalized engine torque (0.35..1.0) from RPM (0..1) per engine character:
 * - rotary (FD-3S 13B-REW): silky climb, loves living near 7000–8600 RPM
 * - inline6 (BNR34 RB26DETT): strong twin-turbo midrange punch, holds flat high
 * - twincam (AE86 4A-GE): light low-end, peaky eager top-end screamer
 */
function sampleTorqueCurve(rpmNorm: number, profile: CarSpec['soundProfile']): number {
  const r = THREE.MathUtils.clamp(rpmNorm, 0, 1);
  if (profile === 'rotary') {
    const low = 0.56 + r * 0.46;
    const peak = Math.exp(-Math.pow((r - 0.72) / 0.36, 2)) * 0.22;
    const redlineDrop = r > 0.9 ? (r - 0.9) * 2.1 : 0;
    return THREE.MathUtils.clamp(low + peak - redlineDrop, 0.42, 1.04);
  }
  if (profile === 'inline6') {
    const spool = 1 - Math.exp(-r * 5.2);
    const plateau = 0.52 + spool * 0.46;
    const topEnd = r > 0.84 ? (r - 0.84) * 1.45 : 0;
    return THREE.MathUtils.clamp(plateau + 0.08 * Math.sin(r * Math.PI) - topEnd, 0.48, 1.06);
  }
  // twincam
  const rise = 0.46 + Math.pow(r, 0.85) * 0.5;
  const vvtBump = Math.exp(-Math.pow((r - 0.78) / 0.26, 2)) * 0.16;
  const drop = r > 0.93 ? (r - 0.93) * 2.4 : 0;
  return THREE.MathUtils.clamp(rise + vvtBump - drop, 0.42, 1.0);
}

/** Smooth Pacejka-inspired lateral slip curve: crisp initial bite -> broad controllable drift plateau */
function progressiveSlipForce(slipAbsRad: number, peakRad: number): number {
  const x = slipAbsRad / Math.max(0.05, peakRad);
  // Rises steeply to 1.0 at x=1, tapers smoothly to ~0.78 instead of snapping to zero
  if (x <= 1.0) {
    return Math.sin(x * Math.PI * 0.5);
  }
  return Math.max(0.68, 1.0 - 0.24 * (1 - Math.exp(-(x - 1.0) * 1.25)));
}

const SURFACE_GRIP: Record<RoadSurfaceType, number> = {
  asphalt: 1.0,
  tunnel: 0.96,
  curb: 0.82,
  shoulder: 0.72,
};

function classifyRoadSurface(progress: number, absLatOffset: number, roadHalfWidth: number): RoadSurfaceType {
  if (progress >= 0.74 && progress <= 0.88) return 'tunnel';
  const distFromEdge = roadHalfWidth - absLatOffset;
  if (distFromEdge < 0.75) return 'shoulder';
  if (distFromEdge < 1.55) return 'curb';
  return 'asphalt';
}

/** Deterministic uneven mountain road micro-bump profile + curb rumble teeth (zero allocations) */
function sampleRoadSurfaceBump(x: number, z: number, progress: number, absLatOffset: number, roadHalfWidth: number): number {
  // Multi-scale asphalt crown ripples & subtle touge undulations
  const wave =
    Math.sin(x * 0.34 + z * 0.29) * 0.015 +
    Math.cos(x * 0.82 - z * 0.61) * 0.008 +
    Math.sin(progress * Math.PI * 36) * 0.014;
  // Subtle rhythmic concrete expansion joints inside tunnel (s in 0.74..0.88)
  const inTunnel = progress >= 0.74 && progress <= 0.88;
  const joint = inTunnel
    ? Math.pow(Math.max(0, Math.sin(progress * Math.PI * 190)), 14) * -0.026
    : 0;
  // Red-white rumble curb teeth near road edge
  const distFromEdge = roadHalfWidth - absLatOffset;
  const onCurb = !inTunnel && distFromEdge >= 0.75 && distFromEdge < 1.55;
  const curb = onCurb ? Math.sin(progress * Math.PI * 760) * 0.024 + 0.016 : 0;
  // Rougher worn gravel shoulder hugging the guardrail
  const shoulder = distFromEdge < 0.75
    ? ((0.75 - distFromEdge) / 0.75) * (Math.sin(x * 2.5 + z * 2.9) * 0.026 - 0.014)
    : 0;
  return wave + joint + curb + shoulder;
}

export function createInitialPhysicsState(track: TougeTrack): DriftPhysicsState {
  const startIdx = Math.floor(track.samples.length * 0.025);
  const sp = track.samples[startIdx];
  const heading = Math.atan2(-sp.tangent.x, -sp.tangent.z);
  return {
    position: sp.position.clone(),
    velocity: new THREE.Vector3(),
    heading,
    angularVel: 0,
    steerVisual: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    chassisHeave: 0,
    airHeight: 0,
    wheelComp: [0, 0, 0, 0],
    wheelLoad: [1, 1, 1, 1],
    wheelGrounded: [true, true, true, true],
    wheelOmega: [0, 0, 0, 0],
    wheelSurface: ['asphalt', 'asphalt', 'asphalt', 'asphalt'],
    brakeHeat: [0, 0, 0, 0],
    chassisVib: 0,
    longAccel: 0,
    latAccel: 0,
    absActive: false,
    surfaceType: 'asphalt',
    surfaceGrip: 1.0,
    speedMs: 0,
    speedKmh: 0,
    vForward: 0,
    vLateral: 0,
    slipAngleRad: 0,
    slipAngleDeg: 0,
    slipRatio: 0,
    gear: 1,
    rpmNorm: 0.14,
    shiftCutTimer: 0,
    nitro: 1.0,
    isNitroActive: false,
    isDrifting: false,
    driftScoreCurrent: 0,
    driftMultiplier: 1,
    driftChainTimer: 0,
    totalScore: 0,
    comboCount: 0,
    maxDriftAngle: 0,
    longestDriftScore: 0,
    lastDriftSign: 0,
    trackIndex: startIdx,
    progress: sp.s,
    lapNumber: 1,
    zoneName: sp.zoneName,
    backfirePulse: 0,
    wallHitStrength: 0,
    wallHitPoint: new THREE.Vector3(),
    clipBonusFlash: null,
    clipFlashTimer: 0,
    hitstopTimer: 0,
    justBankedScore: 0,
  };
}

export class DriftPhysics {
  private lastClipCooldown = new Map<number, number>();
  private lastProgress = 0.025;
  private chainTimeRemaining = 0;
  private maxChainGrace = 2.4;
  private steerInputSmoothed = 0;
  private throttleSmoothed = 0;
  private brakeSmoothed = 0;
  private prevVForward = 0;
  private prevVLat = 0;
  private wheelCompVel: [number, number, number, number] = [0, 0, 0, 0];
  private chassisHeaveVel = 0;
  private chassisPitchVel = 0;
  private chassisRollVel = 0;
  private airVel = 0;
  private prevRoadY = 0;
  private prevRoadSlope = 0;
  private hasPrevRoad = false;
  private shiftCooldown = 0;

  public reset(state: DriftPhysicsState, track: TougeTrack) {
    const fresh = createInitialPhysicsState(track);
    Object.assign(state, fresh);
    state.position.copy(fresh.position);
    state.velocity.copy(fresh.velocity);
    state.wheelComp = [0, 0, 0, 0];
    state.wheelLoad = [1, 1, 1, 1];
    state.wheelGrounded = [true, true, true, true];
    state.wheelOmega = [0, 0, 0, 0];
    state.wheelSurface = ['asphalt', 'asphalt', 'asphalt', 'asphalt'];
    state.brakeHeat = [0, 0, 0, 0];
    state.airHeight = 0;
    this.lastClipCooldown.clear();
    this.lastProgress = fresh.progress;
    this.chainTimeRemaining = 0;
    this.steerInputSmoothed = 0;
    this.throttleSmoothed = 0;
    this.brakeSmoothed = 0;
    this.prevVForward = 0;
    this.prevVLat = 0;
    this.wheelCompVel = [0, 0, 0, 0];
    this.chassisHeaveVel = 0;
    this.chassisPitchVel = 0;
    this.chassisRollVel = 0;
    this.airVel = 0;
    this.prevRoadY = 0;
    this.prevRoadSlope = 0;
    this.hasPrevRoad = false;
    this.shiftCooldown = 0;
  }

  public step(
    state: DriftPhysicsState,
    input: InputState,
    tuning: TuningConfig,
    spec: CarSpec,
    track: TougeTrack,
    dt: number,
    wetGripMult = 1.0
  ) {
    state.justBankedScore = 0;
    state.wallHitStrength = 0;
    state.absActive = false;
    state.backfirePulse = Math.max(0, state.backfirePulse - dt * 4.5);
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (state.shiftCutTimer > 0) state.shiftCutTimer = Math.max(0, state.shiftCutTimer - dt);
    if (state.clipFlashTimer > 0) {
      state.clipFlashTimer -= dt;
      if (state.clipFlashTimer <= 0) state.clipBonusFlash = null;
    }
    this.lastClipCooldown.forEach((v, k) => {
      if (v - dt <= 0) this.lastClipCooldown.delete(k);
      else this.lastClipCooldown.set(k, v - dt);
    });

    // Hitstop micro-freeze on heavy guardrail smack
    if (state.hitstopTimer > 0) {
      state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
      return;
    }

    // --- 1. PROGRESSIVE INPUT SMOOTHING (Speed-sensitive steering + pedal modulation) ---
    const fx = -Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const rx = Math.cos(state.heading);
    const rz = -Math.sin(state.heading);

    let vFwd = state.velocity.x * fx + state.velocity.z * fz;
    let vLat = state.velocity.x * rx + state.velocity.z * rz;
    const absSpeedPre = Math.abs(vFwd);

    // Speed-sensitive steering: nimble low-speed lock, calm progressive high-speed sensitivity
    const speedSteerScale = THREE.MathUtils.lerp(1.0, 0.58, THREE.MathUtils.clamp(absSpeedPre / 58, 0, 1));
    let rawSteer = input.steerAnalog;
    if (input.left) rawSteer += 1;
    if (input.right) rawSteer -= 1;
    rawSteer = THREE.MathUtils.clamp(rawSteer, -1, 1) * speedSteerScale;
    const steerResp = Math.abs(rawSteer) > 0.01 ? THREE.MathUtils.lerp(10.5, 6.8, Math.min(1, absSpeedPre / 45)) : 13.5;
    this.steerInputSmoothed = THREE.MathUtils.damp(this.steerInputSmoothed, rawSteer, steerResp, dt);

    // Progressive throttle & brake pedal response (avoids abrupt binary jerk)
    const rawThrottle = input.throttle ? 1 : 0;
    const rawBrake = input.brake ? 1 : 0;
    this.throttleSmoothed = THREE.MathUtils.damp(this.throttleSmoothed, rawThrottle, rawThrottle > 0 ? 11.5 : 16.0, dt);
    this.brakeSmoothed = THREE.MathUtils.damp(this.brakeSmoothed, rawBrake, rawBrake > 0 ? 13.5 : 18.0, dt);

    // Surface friction (smooth asphalt vs tunnel vs rumble curb vs dusty shoulder vs dynamic rain wetness)
    const closestPre = track.queryClosest(state.position.x, state.position.z, state.trackIndex);
    const roadHalfVisual = track.roadWidth * 0.5;
    const preSurface = classifyRoadSurface(closestPre.sample.s, Math.abs(closestPre.lateralOffset), roadHalfVisual);
    state.surfaceType = preSurface;
    const effectiveSurfaceGrip = wetGripMult * SURFACE_GRIP[preSurface];
    state.surfaceGrip = effectiveSurfaceGrip;

    // --- 2. ENGINE TORQUE CURVE, 6-SPEED TRANSMISSION & WEIGHT-BASED ACCELERATION ---
    const massKg = spec.baseWeight;
    const finalDrive = FINAL_DRIVE_BASE * tuning.gearRatio;
    const boostMult = 0.86 + tuning.turboBoost * 0.2;
    const maxTopMs = (60 + (tuning.horsepower - 300) * 0.036) / (0.85 + tuning.gearRatio * 0.15);

    const wantsNitro = input.nitro && state.nitro > 0.02 && (input.throttle || vFwd > 8);
    state.isNitroActive = wantsNitro;
    if (wantsNitro) {
      state.nitro = Math.max(0, state.nitro - dt * 0.26);
    } else {
      const driftRefill = state.isDrifting ? 0.14 + state.slipRatio * 0.14 : 0.025;
      state.nitro = Math.min(1, state.nitro + dt * driftRefill);
    }

    // Automatic 6-speed gearbox with hysteresis & realistic shift cut
    const gearRatioActive = state.gear > 0 ? GEAR_RATIOS[state.gear] : GEAR_RATIOS[1];
    const wheelR = WHEEL_RADIUS_DEFAULT;
    // Wheel-driven RPM mapped cleanly to spec redline
    const rawWheelRpm = (Math.max(0, vFwd) / (wheelR * Math.PI * 2)) * gearRatioActive * finalDrive * 60;
    const rawRpmNorm = THREE.MathUtils.clamp(rawWheelRpm / spec.redline, 0.12, 1.02);

    if (vFwd < -0.6 && !input.throttle) {
      state.gear = -1;
      state.rpmNorm = THREE.MathUtils.damp(
        state.rpmNorm,
        THREE.MathUtils.clamp(0.16 + Math.abs(vFwd) / 16, 0.16, 0.9),
        10,
        dt
      );
    } else {
      if (state.gear < 1) state.gear = 1;
      // Hysteretic upshift / downshift (avoids rapid gear hunting!)
      if (this.shiftCooldown <= 0) {
        if (state.gear < 6 && rawRpmNorm > (wantsNitro ? 0.94 : 0.89)) {
          state.gear += 1;
          state.shiftCutTimer = 0.085;
          this.shiftCooldown = 0.28;
          state.backfirePulse = Math.max(state.backfirePulse, 0.85 + tuning.turboBoost * 0.22);
        } else if (state.gear > 1 && rawRpmNorm < 0.44 && vFwd > 2) {
          state.gear -= 1;
          this.shiftCooldown = 0.22;
        }
      }
      // Subtle clutch slip near launch + wheelspin rev flare when drifting
      const nextRatio = GEAR_RATIOS[state.gear];
      const drivenRpm = (Math.max(0, vFwd) / (wheelR * Math.PI * 2)) * nextRatio * finalDrive * 60 / spec.redline;
      const launchFlare = vFwd < 10 ? this.throttleSmoothed * 0.22 : 0;
      const slipFlare = state.isDrifting ? 0.14 * state.slipRatio : 0;
      const targetRpm = THREE.MathUtils.clamp(
        Math.max(0.14, drivenRpm + launchFlare + slipFlare + (wantsNitro ? 0.08 : 0)),
        0.13,
        0.99
      );
      state.rpmNorm = THREE.MathUtils.damp(state.rpmNorm, targetRpm, state.shiftCutTimer > 0 ? 18 : 11, dt);
    }

    // Torque curve × gear ratio × shift cut × rear tire grip limit
    const torqueCurve = sampleTorqueCurve(state.rpmNorm, spec.soundProfile);
    const peakForceN = (tuning.horsepower * 10.6) * boostMult;
    const gearTorqueScale = 0.42 + (gearRatioActive / GEAR_RATIOS[1]) * 0.58;
    const shiftCutScale = state.shiftCutTimer > 0 ? 0.18 : 1.0;
    const rearLoadAvg = 0.5 * (state.wheelLoad[2] + state.wheelLoad[3]);
    const tractionMaxN = massKg * 9.81 * THREE.MathUtils.lerp(0.82, 1.38, tuning.tireGrip) * effectiveSurfaceGrip * THREE.MathUtils.clamp(rearLoadAvg, 0.72, 1.35);

    let longForceN = 0;
    if (this.throttleSmoothed > 0.01 || wantsNitro) {
      const topCap = wantsNitro ? maxTopMs * 1.24 : maxTopMs;
      const speedRatio = Math.min(1, Math.max(0, vFwd) / topCap);
      const aeroHeadroom = 1 - Math.pow(speedRatio, 2.2) * 0.85;
      const rawDriveN = peakForceN * torqueCurve * gearTorqueScale * shiftCutScale * (wantsNitro ? 1.48 : this.throttleSmoothed) * aeroHeadroom;
      // Soft traction cap so low-grip tires spin up progressively instead of teleporting
      longForceN += Math.min(rawDriveN, tractionMaxN * (wantsNitro ? 1.42 : 1.18));
    } else if (vFwd > 2.2) {
      // Authentic off-throttle engine braking proportional to RPM and gear ratio
      const engBrakeN = massKg * (0.48 + state.rpmNorm * 1.15) * (gearRatioActive / GEAR_RATIOS[4]);
      longForceN -= engBrakeN;
    }

    // Braking with bias distribution & gentle ABS modulation
    if (this.brakeSmoothed > 0.01) {
      if (vFwd > 1.8) {
        const frontBias = tuning.brakeBias;
        const rawBrakeN = massKg * (18.5 + frontBias * 3.8) * this.brakeSmoothed;
        const tireLimitN = massKg * 13.5 * effectiveSurfaceGrip * THREE.MathUtils.lerp(0.85, 1.22, tuning.tireGrip);
        if (rawBrakeN > tireLimitN) {
          state.absActive = true;
          // Mild ABS oscillation preserves crisp steering bite under threshold braking
          const absPulse = 0.94 + 0.06 * Math.sin(this.chainTimeRemaining * 40 + vFwd * 12);
          longForceN -= tireLimitN * absPulse;
        } else {
          longForceN -= rawBrakeN;
        }
      } else {
        // Smooth reverse gear acceleration
        longForceN -= massKg * 11.2 * this.brakeSmoothed;
      }
    }

    if (input.handbrake && vFwd > 0.8) {
      longForceN -= massKg * (6.2 + (1 - tuning.brakeBias) * 5.2);
    }

    // Realistic aerodynamic drag (CdA * 0.5 * rho * v^2) + rolling resistance
    const aeroDragN = 0.44 * vFwd * Math.abs(vFwd);
    const rollingResN = massKg * 0.175 * vFwd;
    longForceN -= aeroDragN + rollingResN;

    const accelFwd = longForceN / massKg;
    vFwd = THREE.MathUtils.clamp(vFwd + accelFwd * dt, -18, maxTopMs * 1.26);

    // --- 3. PROGRESSIVE TIRE GRIP, WEIGHT TRANSFER & CONTROLLED OVERSTEER ---
    const absSpeed = Math.abs(vFwd);
    const speedFactor = THREE.MathUtils.clamp(absSpeed / 10.5, 0, 1);
    const maxAngleRad = THREE.MathUtils.degToRad(tuning.steeringAngle);
    const slipRad = absSpeed > 1.5 ? Math.atan2(vLat, Math.max(3.6, Math.abs(vFwd))) : 0;

    // Progressive Pacejka-inspired lateral grip modulation
    const peakSlipRad = THREE.MathUtils.lerp(0.16, 0.24, tuning.tireGrip);
    const gripProfile = progressiveSlipForce(Math.abs(slipRad), peakSlipRad);
    const camberBonus = (tuning.camber / 12) * 0.14;
    const baseGrip = THREE.MathUtils.lerp(2.25, 6.2, tuning.tireGrip) * (1 - camberBonus * 0.28) * effectiveSurfaceGrip;
    const diffLoose = tuning.diffLock * 0.36;
    const throttleKick = (this.throttleSmoothed > 0.25 || wantsNitro) && Math.abs(this.steerInputSmoothed) > 0.11 && vFwd > 9 ? 1 : 0;

    // Under braking, forward weight transfer increases front turn-in and unloads rear (realistic trail braking!)
    const brakeUnloadsRear = this.brakeSmoothed > 0.25 && vFwd > 6 ? 0.84 : 1.0;

    let lateralGrip = baseGrip * gripProfile * brakeUnloadsRear;
    if (input.handbrake) {
      lateralGrip *= 0.28;
    } else if (throttleKick) {
      lateralGrip *= THREE.MathUtils.lerp(0.84, 0.5, diffLoose + (1 - tuning.tireGrip) * 0.38);
    }

    // Yaw turn authority with slight natural inertia lag
    const reverseSign = vFwd >= -0.2 ? 1 : -1;
    const turnAuthority = (2.15 + tuning.steeringAngle * 0.022) * speedFactor;
    let targetYawVel = this.steerInputSmoothed * turnAuthority * reverseSign;

    if (input.handbrake && absSpeed > 6) {
      targetYawVel *= 1.55 + (1 - tuning.brakeBias) * 0.32;
    } else if (throttleKick && Math.abs(slipRad) > 0.07) {
      targetYawVel *= 1.16 + diffLoose * 0.24;
    } else if (this.brakeSmoothed > 0.3 && Math.abs(this.steerInputSmoothed) > 0.15 && absSpeed > 10) {
      // Trail-braking nose bite
      targetYawVel *= 1.14;
    }

    const yawDamp = THREE.MathUtils.lerp(6.8, 11.2, tuning.driftAssist);
    state.angularVel = THREE.MathUtils.damp(state.angularVel, targetYawVel, yawDamp, dt);

    // Progressive counter-steer stabilization at drift angle limit (prevents frustrating spinouts)
    const sweetSpotRad = maxAngleRad * 1.05;
    if (Math.abs(slipRad) > sweetSpotRad && vFwd > 5) {
      const excess = Math.abs(slipRad) - sweetSpotRad;
      const pushBack = Math.sign(slipRad) * excess * (3.2 + tuning.driftAssist * 6.5);
      state.angularVel += pushBack * dt;
      vLat *= 1 - Math.min(0.65, dt * (2.4 + tuning.driftAssist * 4.5));
    }

    // Pneumatic trail self-centering torque when releasing steering
    if (Math.abs(this.steerInputSmoothed) < 0.04 && Math.abs(slipRad) > 0.05 && vFwd > 5) {
      state.angularVel = THREE.MathUtils.damp(state.angularVel, slipRad * (1.25 + tuning.driftAssist * 2.5), 5.6, dt);
    }

    // Rotate heading
    state.heading += state.angularVel * dt;

    // Recompute car basis to transfer momentum authentically into sideways drift
    const nfx = -Math.sin(state.heading);
    const nfz = -Math.cos(state.heading);
    const nrx = Math.cos(state.heading);
    const nrz = -Math.sin(state.heading);

    let nextVFwd = state.velocity.x * nfx + state.velocity.z * nfz;
    let nextVLat = state.velocity.x * nrx + state.velocity.z * nrz;

    const dFwd = vFwd - (state.velocity.x * fx + state.velocity.z * fz);
    nextVFwd += dFwd;

    // Power-oversteer & handbrake rear breakaway
    if (throttleKick && vFwd > 10 && !input.handbrake) {
      nextVLat -= this.steerInputSmoothed * (3.1 + diffLoose * 3.7 + (1 - tuning.tireGrip) * 2.3) * dt;
    }
    if (input.handbrake && vFwd > 8) {
      nextVLat -= this.steerInputSmoothed * 6.2 * dt;
    }

    // Smooth lateral grip damping (progressive recovery as slip decreases)
    nextVLat *= Math.exp(-lateralGrip * dt);

    // Maintain exciting forward thrust during held drift sweet spot
    if ((this.throttleSmoothed > 0.2 || wantsNitro) && Math.abs(slipRad) > 0.24 && vFwd > 10) {
      nextVFwd += (2.6 + tuning.turboBoost * 2.0) * dt;
    }

    // Reconstruct world velocity & integrate position
    state.velocity.set(
      nfx * nextVFwd + nrx * nextVLat,
      0,
      nfz * nextVFwd + nrz * nextVLat
    );
    state.position.addScaledVector(state.velocity, dt);

    // Compute smoothed chassis accelerations for physical weight transfer
    const rawLongA = THREE.MathUtils.clamp((nextVFwd - this.prevVForward) / Math.max(dt, 1e-4), -18, 16);
    const rawLatA = THREE.MathUtils.clamp((nextVLat - this.prevVLat) / Math.max(dt, 1e-4) + state.angularVel * nextVFwd, -22, 22);
    this.prevVForward = nextVFwd;
    this.prevVLat = nextVLat;
    state.longAccel = THREE.MathUtils.damp(state.longAccel, rawLongA, 14, dt);
    state.latAccel = THREE.MathUtils.damp(state.latAccel, rawLatA, 14, dt);

    // --- 4. TRACK SURFACE, ELEVATION & GUARDRAIL COLLISION ---
    const closest = track.queryClosest(state.position.x, state.position.z, state.trackIndex);
    state.trackIndex = closest.index;
    const sp = closest.sample;
    state.progress = sp.s;
    state.zoneName = sp.zoneName;

    if (this.lastProgress > 0.85 && sp.s < 0.15) {
      state.lapNumber += 1;
    }
    this.lastProgress = sp.s;

    const halfRoad = track.roadWidth * 0.5 - 1.15;
    if (Math.abs(closest.lateralOffset) > halfRoad) {
      const sign = Math.sign(closest.lateralOffset);
      const excess = Math.abs(closest.lateralOffset) - halfRoad;
      state.position.x -= sp.right.x * sign * excess;
      state.position.z -= sp.right.z * sign * excess;

      const vn = state.velocity.x * (sp.right.x * sign) + state.velocity.z * (sp.right.z * sign);
      if (vn > 0.5) {
        state.wallHitStrength = Math.min(1, vn / 14);
        state.wallHitPoint.copy(state.position).addScaledVector(sp.right, sign * 0.9);
        state.wallHitPoint.y = sp.position.y + 0.55;

        // Impulse excites suspension chassis roll/heave realistically
        this.chassisRollVel += -sign * state.wallHitStrength * 0.95;
        this.chassisHeaveVel += state.wallHitStrength * 0.45;

        state.velocity.x -= sp.right.x * sign * vn * 1.28;
        state.velocity.z -= sp.right.z * sign * vn * 1.28;
        state.velocity.multiplyScalar(vn > 9 ? 0.78 : 0.93);

        if (vn > 11) {
          state.hitstopTimer = 0.04;
          if (state.driftScoreCurrent > 0) {
            state.driftScoreCurrent = Math.floor(state.driftScoreCurrent * 0.5);
          }
          state.driftMultiplier = Math.max(1, state.driftMultiplier - 1);
        }
      }
    }

    const clampedLat = THREE.MathUtils.clamp(closest.lateralOffset, -halfRoad, halfRoad);
    const roadY = sp.position.y + Math.sin(sp.bank) * clampedLat;
    state.position.y = roadY;

    // Track road crest curvature to drive believable airborne crest unload & landing compression
    const roadHalfVisualEnd = track.roadWidth * 0.5;
    if (this.hasPrevRoad) {
      const slope = (roadY - this.prevRoadY) / Math.max(dt, 1e-4);
      const slopeAccel = (slope - this.prevRoadSlope) / Math.max(dt, 1e-4);
      // Fast crest (negative slopeAccel) launches chassis lightly upward off high-speed bumps
      if (state.airHeight <= 0.004 && slopeAccel < -11.5 && absSpeed > 26) {
        this.airVel = Math.min(2.6, Math.max(this.airVel, (-slopeAccel - 11.0) * 0.085));
      }
      this.prevRoadSlope = slope;
    }
    this.prevRoadY = roadY;
    this.hasPrevRoad = true;

    // Airborne vertical kinematics (gravity 9.81 m/s^2)
    if (state.airHeight > 0 || this.airVel > 0.02) {
      this.airVel -= 9.81 * dt;
      state.airHeight += this.airVel * dt;
      if (state.airHeight <= 0) {
        const impactVel = Math.max(0, -this.airVel);
        state.airHeight = 0;
        this.airVel = 0;
        // Landing compresses all 4 corners and dips chassis heave naturally
        if (impactVel > 0.35) {
          this.chassisHeaveVel -= Math.min(1.4, impactVel * 0.42);
          for (let i = 0; i < 4; i++) {
            this.wheelCompVel[i] += Math.min(1.2, impactVel * 0.38);
          }
        }
      }
    }

    // --- 5. INDEPENDENT 4-CORNER SPRING-DAMPER + ANTI-ROLL BAR SUSPENSION ---
    const halfWB = spec.wheelBase * 0.5;
    const halfTW = spec.trackWidth * 0.5;
    const wheelOffsets: readonly [number, number][] = [
      [-halfTW, -halfWB], // FL
      [halfTW, -halfWB],  // FR
      [-halfTW, halfWB],  // RL
      [halfTW, halfWB],   // RR
    ];

    // Weight transfer ratios derived from center of mass height, wheelbase, and track width
    const dFzLong = (state.longAccel / 9.81) * (CG_HEIGHT / spec.wheelBase);
    const dFzLat = (state.latAccel / 9.81) * (CG_HEIGHT / spec.trackWidth);

    const springK = THREE.MathUtils.lerp(48, 122, tuning.suspensionStiff);
    const damperC = THREE.MathUtils.lerp(8.0, 16.5, tuning.suspensionStiff);
    const arbK = THREE.MathUtils.lerp(22, 54, tuning.suspensionStiff);

    let onCurbCount = 0;
    let onShoulderCount = 0;
    let avgComp = 0;
    const cornerForce: [number, number, number, number] = [0, 0, 0, 0];

    // Compute anti-roll bar transfer force across Front (0,1) and Rear (2,3) axles
    const arbFront = arbK * (state.wheelComp[0] - state.wheelComp[1]);
    const arbRear = arbK * (state.wheelComp[2] - state.wheelComp[3]);

    for (let i = 0; i < 4; i++) {
      const [ox, oz] = wheelOffsets[i];
      const wx = state.position.x + nrx * ox - nfx * oz;
      const wz = state.position.z + nrz * ox - nfz * oz;
      const wheelLatAbs = Math.abs(clampedLat + ox);
      const wSurf = classifyRoadSurface(state.progress, wheelLatAbs, roadHalfVisualEnd);
      state.wheelSurface[i] = wSurf;
      if (wSurf === 'curb') onCurbCount++;
      else if (wSurf === 'shoulder') onShoulderCount++;

      const isRear = i >= 2;
      const isRight = i === 1 || i === 3;
      const loadTransfer = (isRear ? dFzLong : -dFzLong) + (isRight ? -dFzLat : dFzLat);

      const bumpY = sampleRoadSurfaceBump(wx, wz, state.progress, wheelLatAbs, roadHalfVisualEnd);
      const groundGap = state.airHeight - Math.max(0, bumpY);
      const grounded = groundGap < 0.085;
      state.wheelGrounded[i] = grounded;

      if (!grounded) {
        // Airborne full droop extension under gravity / spring rebound
        state.wheelLoad[i] = 0;
        const droopTarget = -0.095;
        const disp = droopTarget - state.wheelComp[i];
        this.wheelCompVel[i] += (disp * 36 - this.wheelCompVel[i] * 7.5) * dt;
        state.wheelComp[i] = THREE.MathUtils.clamp(state.wheelComp[i] + this.wheelCompVel[i] * dt, -0.1, 0.09);
        cornerForce[i] = -0.18;
      } else {
        const arbTorque = isRear ? (isRight ? arbRear : -arbRear) : (isRight ? arbFront : -arbFront);
        const targetComp = THREE.MathUtils.clamp(
          bumpY - state.airHeight * 0.45 + (loadTransfer) * 0.044,
          -0.085,
          0.095
        );
        const disp = targetComp - state.wheelComp[i];
        // Asymmetric damping: stiffer in rebound than compression for planted touge handling
        const damp = this.wheelCompVel[i] < 0 ? damperC * 1.24 : damperC;
        const fSpring = disp * springK + arbTorque * 0.35;
        const fDamp = -this.wheelCompVel[i] * damp;
        this.wheelCompVel[i] += (fSpring + fDamp) * dt;
        state.wheelComp[i] = THREE.MathUtils.clamp(state.wheelComp[i] + this.wheelCompVel[i] * dt, -0.09, 0.095);
        state.wheelLoad[i] = THREE.MathUtils.clamp(1.0 + loadTransfer + state.wheelComp[i] * 2.2, 0.35, 1.65);
        cornerForce[i] = state.wheelComp[i];
      }
      avgComp += cornerForce[i];
    }
    avgComp *= 0.25;

    // Couple chassis pitch, roll & heave directly from the 4 corner suspension forces + inertial transfer
    const flex = THREE.MathUtils.lerp(1.36, 0.56, tuning.suspensionStiff);
    const suspPitch = ((cornerForce[0] + cornerForce[1]) - (cornerForce[2] + cornerForce[3])) * 0.22;
    const suspRoll = ((cornerForce[0] + cornerForce[2]) - (cornerForce[1] + cornerForce[3])) * 0.24;
    const pitchTarget = THREE.MathUtils.clamp(state.longAccel * 0.0044 + suspPitch, -0.072, 0.058) * flex;
    const rollTarget = THREE.MathUtils.clamp(-state.latAccel * 0.0042 + suspRoll, -0.098, 0.098) * flex;
    const heaveTarget = THREE.MathUtils.clamp(avgComp * 0.58 - Math.abs(state.longAccel) * 0.0005, -0.05, 0.05);

    const chassisK = THREE.MathUtils.lerp(42, 96, tuning.suspensionStiff);
    const chassisC = THREE.MathUtils.lerp(8.8, 16.0, tuning.suspensionStiff);
    this.chassisPitchVel += ((pitchTarget - state.bodyPitch) * chassisK - this.chassisPitchVel * chassisC) * dt;
    this.chassisRollVel += ((rollTarget - state.bodyRoll) * chassisK - this.chassisRollVel * chassisC) * dt;
    this.chassisHeaveVel += ((heaveTarget - state.chassisHeave) * (chassisK * 1.1) - this.chassisHeaveVel * (chassisC * 1.05)) * dt;

    state.bodyPitch = THREE.MathUtils.clamp(state.bodyPitch + this.chassisPitchVel * dt, -0.1, 0.09);
    state.bodyRoll = THREE.MathUtils.clamp(state.bodyRoll + this.chassisRollVel * dt, -0.13, 0.13);
    state.chassisHeave = THREE.MathUtils.clamp(state.chassisHeave + this.chassisHeaveVel * dt, -0.06, 0.06);

    // Individual wheel rotational velocities (wheelOmega[4]) & brake rotor thermal heating
    const baseOmega = nextVFwd / wheelR;
    const absPulseVisual = state.absActive ? (0.45 + 0.55 * Math.sin(performance.now() * 0.048)) : 1.0;
    const wheelSpinFactor = (this.throttleSmoothed > 0.25 || wantsNitro)
      ? (1.0 + (state.isDrifting ? 0.52 * state.slipRatio : 0.14 * (1 - Math.min(1, absSpeed / 22))) + (wantsNitro ? 0.32 : 0))
      : 1.0;
    const brakingActive = this.brakeSmoothed > 0.15 && nextVFwd > 1.5;

    for (let i = 0; i < 4; i++) {
      const isRear = i >= 2;
      let targetOmega = baseOmega;
      if (input.handbrake && isRear && nextVFwd > 1.0) {
        // Locked rear axle under handbrake pull
        targetOmega = 0;
      } else if (brakingActive) {
        const lockFactor = state.absActive ? 0.22 + 0.62 * absPulseVisual : 0.88 - (isRear ? 0.06 : 0.12) * this.brakeSmoothed;
        targetOmega = baseOmega * lockFactor;
      } else if (isRear && state.wheelGrounded[i]) {
        targetOmega = baseOmega * wheelSpinFactor;
      } else if (!state.wheelGrounded[i] && isRear && this.throttleSmoothed > 0.2) {
        // Unloaded rear wheel free-spins faster in the air
        targetOmega = baseOmega * 1.45;
      }
      state.wheelOmega[i] = THREE.MathUtils.damp(state.wheelOmega[i], targetOmega, isRear && input.handbrake ? 22 : 14, dt);

      // Rotor heat climbs under hard braking (biased toward front axle) and cools smoothly with airflow
      const heatRate = brakingActive
        ? (isRear ? (1 - tuning.brakeBias) : tuning.brakeBias) * (absSpeed / 36) * this.brakeSmoothed * 0.95
        : (input.handbrake && isRear && absSpeed > 8 ? 0.42 : 0);
      const coolRate = 0.085 + (absSpeed / 55) * 0.24;
      state.brakeHeat[i] = THREE.MathUtils.clamp(state.brakeHeat[i] + (heatRate - coolRate * state.brakeHeat[i]) * dt, 0, 1);
    }

    // Tactile high-speed / curb rumble / shoulder gravel / ABS chassis vibration
    state.chassisVib = THREE.MathUtils.clamp(
      Math.max(0, (absSpeed - 28) / 38) * 0.45 +
        (onCurbCount > 0 ? Math.min(0.65, onCurbCount * 0.28 + absSpeed * 0.01) : 0) +
        (onShoulderCount > 0 ? Math.min(0.45, onShoulderCount * 0.22) : 0) +
        (state.absActive ? 0.28 : 0),
      0,
      1
    );

    // --- 6. TELEMETRY, STEER VISUAL & DRIFT SCORING ---
    state.vForward = nextVFwd;
    state.vLateral = nextVLat;
    state.speedMs = Math.hypot(nextVFwd, nextVLat);
    state.speedKmh = state.speedMs * 3.6;

    state.slipAngleRad = absSpeed > 2.5 ? Math.atan2(nextVLat, Math.max(4, Math.abs(nextVFwd))) : 0;
    state.slipAngleDeg = THREE.MathUtils.radToDeg(state.slipAngleRad);

    // Visual front wheel angle blends player steer + realistic counter-steer during drift
    const counterVisual = THREE.MathUtils.clamp(state.slipAngleRad * 0.68, -0.62, 0.62);
    const targetSteerVisual = THREE.MathUtils.clamp(
      this.steerInputSmoothed * 0.44 + counterVisual * (0.42 + tuning.driftAssist * 0.38),
      -maxAngleRad * 0.8,
      maxAngleRad * 0.8
    );
    state.steerVisual = THREE.MathUtils.damp(state.steerVisual, targetSteerVisual, 14, dt);

    const absDeg = Math.abs(state.slipAngleDeg);
    const isSliding = absDeg >= 10.5 && state.speedKmh >= 24 && nextVFwd > 4;
    state.slipRatio = isSliding
      ? THREE.MathUtils.clamp((absDeg - 8) / 48, 0, 1)
      : (input.handbrake && state.speedKmh > 18 ? 0.65 : state.absActive ? 0.28 : 0);

    if (isSliding) {
      const curSign = Math.sign(state.slipAngleDeg);
      if (state.lastDriftSign !== 0 && curSign !== state.lastDriftSign && state.driftScoreCurrent > 120) {
        state.driftMultiplier = Math.min(8, state.driftMultiplier + 1);
        state.backfirePulse = Math.max(state.backfirePulse, 0.75);
      } else if (!state.isDrifting && this.chainTimeRemaining > 0 && state.driftScoreCurrent > 80) {
        state.driftMultiplier = Math.min(8, state.driftMultiplier + 1);
      }
      state.lastDriftSign = curSign;
      state.isDrifting = true;
      this.chainTimeRemaining = this.maxChainGrace;

      const angleMult = THREE.MathUtils.clamp(absDeg / 32, 0.45, 2.3);
      const speedMult = THREE.MathUtils.clamp(state.speedKmh / 68, 0.4, 2.2);
      const pts = 340 * angleMult * speedMult * (wantsNitro ? 1.4 : 1.0) * dt;
      state.driftScoreCurrent += pts;

      if (absDeg > state.maxDriftAngle) state.maxDriftAngle = Math.round(absDeg);

      for (let i = 0; i < track.clippingZones.length; i++) {
        if (this.lastClipCooldown.has(i)) continue;
        const cz = track.clippingZones[i];
        const d = state.position.distanceTo(cz.position);
        if (d < cz.radius) {
          this.lastClipCooldown.set(i, 10.0);
          state.driftScoreCurrent += 1500;
          state.driftMultiplier = Math.min(8, state.driftMultiplier + 1);
          state.clipBonusFlash = `${cz.label} +1500`;
          state.clipFlashTimer = 1.6;
        }
      }
    } else {
      state.isDrifting = false;
      if (this.chainTimeRemaining > 0) {
        this.chainTimeRemaining -= dt;
        if (this.chainTimeRemaining <= 0) {
          if (state.driftScoreCurrent >= 50) {
            const banked = Math.round(state.driftScoreCurrent) * state.driftMultiplier;
            state.totalScore += banked;
            state.comboCount += 1;
            if (banked > state.longestDriftScore) state.longestDriftScore = banked;
            state.justBankedScore = banked;
          }
          state.driftScoreCurrent = 0;
          state.driftMultiplier = 1;
          state.lastDriftSign = 0;
          this.chainTimeRemaining = 0;
        }
      }
    }

    state.driftChainTimer = this.maxChainGrace > 0 ? Math.max(0, this.chainTimeRemaining / this.maxChainGrace) : 0;
  }
}
