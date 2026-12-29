import * as THREE from 'three';
import type { CarSpec, InputState, TuningConfig } from './types';
import type { TougeTrack } from './track';

export interface DriftPhysicsState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  heading: number;          // radians, 0 faces -Z
  angularVel: number;       // yaw rad/s
  steerVisual: number;      // radians (front wheel visual angle)
  bodyPitch: number;
  bodyRoll: number;
  speedMs: number;
  speedKmh: number;
  vForward: number;
  vLateral: number;
  slipAngleRad: number;
  slipAngleDeg: number;
  slipRatio: number;        // 0..1 for smoke/audio
  gear: number;             // -1, 1..6
  rpmNorm: number;          // 0..1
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

const GEAR_RATIOS = [0, 3.1, 2.22, 1.66, 1.28, 1.02, 0.82];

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
    speedMs: 0,
    speedKmh: 0,
    vForward: 0,
    vLateral: 0,
    slipAngleRad: 0,
    slipAngleDeg: 0,
    slipRatio: 0,
    gear: 1,
    rpmNorm: 0.14,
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
  private prevGear = 1;
  private steerInputSmoothed = 0;

  public reset(state: DriftPhysicsState, track: TougeTrack) {
    const fresh = createInitialPhysicsState(track);
    Object.assign(state, fresh);
    state.position.copy(fresh.position);
    state.velocity.copy(fresh.velocity);
    this.lastClipCooldown.clear();
    this.lastProgress = fresh.progress;
    this.chainTimeRemaining = 0;
    this.prevGear = 1;
    this.steerInputSmoothed = 0;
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
    state.backfirePulse = Math.max(0, state.backfirePulse - dt * 4.5);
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

    // Steering input smoothing for buttery arcade feel
    let rawSteer = input.steerAnalog;
    if (input.left) rawSteer += 1;
    if (input.right) rawSteer -= 1;
    rawSteer = THREE.MathUtils.clamp(rawSteer, -1, 1);
    const steerResp = rawSteer !== 0 ? 9.5 : 12.5;
    this.steerInputSmoothed = THREE.MathUtils.damp(this.steerInputSmoothed, rawSteer, steerResp, dt);

    // Forward & right unit vectors (forward is -Z when heading=0)
    const fx = -Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const rx = Math.cos(state.heading);
    const rz = -Math.sin(state.heading);

    // Decompose horizontal velocity into car frame
    let vFwd = state.velocity.x * fx + state.velocity.z * fz;
    let vLat = state.velocity.x * rx + state.velocity.z * rz;

    // Powertrain stats driven directly by tuning!
    const hpFactor = tuning.horsepower / 550;
    const boostFactor = 0.8 + tuning.turboBoost * 0.25;
    const weightFactor = 1280 / spec.baseWeight;
    const maxSpeedMs = (56 + (tuning.horsepower - 300) * 0.036) / (0.85 + tuning.gearRatio * 0.15);

    const wantsNitro = input.nitro && state.nitro > 0.02 && (input.throttle || vFwd > 8);
    state.isNitroActive = wantsNitro;
    if (wantsNitro) {
      state.nitro = Math.max(0, state.nitro - dt * 0.26);
    } else {
      // Passive slow trickle + rapid recharge while drifting!
      const driftRefill = state.isDrifting ? 0.14 + state.slipRatio * 0.14 : 0.025;
      state.nitro = Math.min(1, state.nitro + dt * driftRefill);
    }

    // Drive force / Braking / Reverse
    const accelBase = 21.5 * hpFactor * boostFactor * weightFactor * tuning.gearRatio;
    const brakeForce = 30.0 + tuning.brakeBias * 8.0;

    if (input.throttle || wantsNitro) {
      const topCap = wantsNitro ? maxSpeedMs * 1.24 : maxSpeedMs;
      const speedNorm = Math.min(1, Math.max(0, vFwd) / topCap);
      const curveMult = 1.0 - speedNorm * 0.62;
      const nitroMult = wantsNitro ? 1.55 : 1.0;
      vFwd += accelBase * curveMult * nitroMult * dt;
    }
    if (input.brake) {
      if (vFwd > 2.5) {
        vFwd -= brakeForce * dt;
      } else {
        vFwd -= 16.5 * dt; // Reverse
      }
    }
    if (input.handbrake && vFwd > 1) {
      vFwd -= (10.5 + (1 - tuning.brakeBias) * 7.5) * dt;
    }

    // Rolling resistance + aerodynamic drag
    const drag = 0.00052 * vFwd * Math.abs(vFwd) + 0.18 * vFwd;
    vFwd -= drag * dt;
    vFwd = THREE.MathUtils.clamp(vFwd, -18, maxSpeedMs * 1.28);

    // --- ARCADE DRIFT STEERING & LATERAL GRIP ---
    const absSpeed = Math.abs(vFwd);
    const speedFactor = THREE.MathUtils.clamp(absSpeed / 11.0, 0, 1);
    const maxAngleRad = THREE.MathUtils.degToRad(tuning.steeringAngle);
    const slipRad = absSpeed > 1.5 ? Math.atan2(vLat, Math.max(3.5, Math.abs(vFwd))) : 0;

    // Lateral grip tuned by Tire Compound, Camber, and Diff Lock
    const camberSlipBonus = (tuning.camber / 12) * 0.14;
    const baseGrip = THREE.MathUtils.lerp(2.1, 6.2, tuning.tireGrip) * (1 - camberSlipBonus * 0.35) * wetGripMult;
    const diffLoose = tuning.diffLock * 0.36;
    const throttleKick = (input.throttle || wantsNitro) && Math.abs(this.steerInputSmoothed) > 0.12 && vFwd > 9 ? 1 : 0;

    // Determine effective lateral grip (much slipperier when handbrake or throttle-kicking!)
    let lateralGrip = baseGrip;
    if (input.handbrake) {
      lateralGrip *= 0.28;
    } else if (throttleKick) {
      lateralGrip *= THREE.MathUtils.lerp(0.86, 0.52, diffLoose + (1 - tuning.tireGrip) * 0.4);
    }

    // Yaw turn authority
    const reverseSign = vFwd >= -0.2 ? 1 : -1;
    const turnAuthority = (2.15 + tuning.steeringAngle * 0.022) * speedFactor;
    let targetYawVel = this.steerInputSmoothed * turnAuthority * reverseSign;

    // Handbrake snap initiation makes initiating huge drifts feel effortless!
    if (input.handbrake && absSpeed > 6) {
      targetYawVel *= 1.55 + (1 - tuning.brakeBias) * 0.35;
    } else if (throttleKick && Math.abs(slipRad) > 0.08) {
      // Extra power-oversteer kick to hold juicy angles around wide hairpins
      targetYawVel *= 1.18 + diffLoose * 0.22;
    }

    // Smooth yaw damping + Smart Drift Angle Assist (prevents spinouts & locks sweet spot!)
    const yawDamp = THREE.MathUtils.lerp(7.5, 11.5, tuning.driftAssist);
    state.angularVel = THREE.MathUtils.damp(state.angularVel, targetYawVel, yawDamp, dt);

    // Subtle counter-steer stabilization when slip angle exceeds sweet spot
    const sweetSpotRad = maxAngleRad * 1.05;
    if (Math.abs(slipRad) > sweetSpotRad && vFwd > 5) {
      const excess = Math.abs(slipRad) - sweetSpotRad;
      const pushBack = Math.sign(slipRad) * excess * (3.2 + tuning.driftAssist * 6.5);
      state.angularVel += pushBack * dt;
      // Softly bleed extreme sideways velocity so car never spins awkwardly backward
      vLat *= 1 - Math.min(0.65, dt * (2.5 + tuning.driftAssist * 4.5));
    }

    // Apply subtle self-aligning torque when steering input is neutral
    if (Math.abs(this.steerInputSmoothed) < 0.05 && Math.abs(slipRad) > 0.06 && vFwd > 5) {
      state.angularVel = THREE.MathUtils.damp(state.angularVel, slipRad * (1.2 + tuning.driftAssist * 2.4), 5.5, dt);
    }

    // Rotate heading
    state.heading += state.angularVel * dt;

    // Recompute car basis after rotation to transfer momentum authentically!
    const nfx = -Math.sin(state.heading);
    const nfz = -Math.cos(state.heading);
    const nrx = Math.cos(state.heading);
    const nrz = -Math.sin(state.heading);

    // Project previous world velocity onto new car frame (this naturally creates sideways drift momentum!)
    let nextVFwd = state.velocity.x * nfx + state.velocity.z * nfz;
    let nextVLat = state.velocity.x * nrx + state.velocity.z * nrz;

    // Apply throttle/brake delta along new forward
    const dFwd = vFwd - (state.velocity.x * fx + state.velocity.z * fz);
    nextVFwd += dFwd;

    // Add gentle power-drift tail-out kick while turning under throttle
    if (throttleKick && vFwd > 10 && !input.handbrake) {
      nextVLat -= this.steerInputSmoothed * (3.2 + diffLoose * 3.8 + (1 - tuning.tireGrip) * 2.4) * dt;
    }
    if (input.handbrake && vFwd > 8) {
      nextVLat -= this.steerInputSmoothed * 6.2 * dt;
    }

    // Lateral tire grip damping
    nextVLat *= Math.exp(-lateralGrip * dt);

    // Keep slight forward thrust when holding a sweet drift angle so combos stay fast & exciting
    if ((input.throttle || wantsNitro) && Math.abs(slipRad) > 0.25 && vFwd > 10) {
      nextVFwd += (2.8 + tuning.turboBoost * 2.2) * dt;
    }

    // Reconstruct world velocity
    state.velocity.set(
      nfx * nextVFwd + nrx * nextVLat,
      0,
      nfz * nextVFwd + nrz * nextVLat
    );

    // Integrate position
    state.position.addScaledVector(state.velocity, dt);

    // --- TRACK SURFACE, ELEVATION & GUARDRAIL COLLISION ---
    const closest = track.queryClosest(state.position.x, state.position.z, state.trackIndex);
    state.trackIndex = closest.index;
    const sp = closest.sample;
    state.progress = sp.s;
    state.zoneName = sp.zoneName;

    // Detect lap wrap
    if (this.lastProgress > 0.85 && sp.s < 0.15) {
      state.lapNumber += 1;
    }
    this.lastProgress = sp.s;

    const halfRoad = track.roadWidth * 0.5 - 1.15;
    if (Math.abs(closest.lateralOffset) > halfRoad) {
      const sign = Math.sign(closest.lateralOffset);
      const excess = Math.abs(closest.lateralOffset) - halfRoad;
      // Push car cleanly back inside guardrail
      state.position.x -= sp.right.x * sign * excess;
      state.position.z -= sp.right.z * sign * excess;

      // Measure impact speed perpendicular to guardrail
      const vn = state.velocity.x * (sp.right.x * sign) + state.velocity.z * (sp.right.z * sign);
      if (vn > 0.5) {
        state.wallHitStrength = Math.min(1, vn / 14);
        state.wallHitPoint.copy(state.position).addScaledVector(sp.right, sign * 0.9);
        state.wallHitPoint.y = sp.position.y + 0.55;

        // Reflect inward gently while preserving forward glide for arcade wall-rides!
        state.velocity.x -= sp.right.x * sign * vn * 1.28;
        state.velocity.z -= sp.right.z * sign * vn * 1.28;
        state.velocity.multiplyScalar(vn > 9 ? 0.78 : 0.93);

        // Only punish combo on very hard frontal slam
        if (vn > 11) {
          state.hitstopTimer = 0.04;
          if (state.driftScoreCurrent > 0) {
            state.driftScoreCurrent = Math.floor(state.driftScoreCurrent * 0.5);
          }
          state.driftMultiplier = Math.max(1, state.driftMultiplier - 1);
        }
      }
    }

    // Clamp Y to exact banked road surface height
    const clampedLat = THREE.MathUtils.clamp(closest.lateralOffset, -halfRoad, halfRoad);
    state.position.y = sp.position.y + Math.sin(sp.bank) * clampedLat;

    // --- TELEMETRY, GEARS, RPM & SUSPENSION VISUALS ---
    state.vForward = nextVFwd;
    state.vLateral = nextVLat;
    state.speedMs = Math.hypot(nextVFwd, nextVLat);
    state.speedKmh = state.speedMs * 3.6;

    state.slipAngleRad = absSpeed > 2.5 ? Math.atan2(nextVLat, Math.max(4, Math.abs(nextVFwd))) : 0;
    state.slipAngleDeg = THREE.MathUtils.radToDeg(state.slipAngleRad);

    // Visual front wheel angle blends player steer + realistic counter-steer look during drift!
    const counterVisual = THREE.MathUtils.clamp(state.slipAngleRad * 0.65, -0.58, 0.58);
    const targetSteerVisual = THREE.MathUtils.clamp(
      this.steerInputSmoothed * 0.42 + counterVisual * (0.4 + tuning.driftAssist * 0.4),
      -maxAngleRad * 0.78,
      maxAngleRad * 0.78
    );
    state.steerVisual = THREE.MathUtils.damp(state.steerVisual, targetSteerVisual, 14, dt);

    // Weight-transfer pitch (squat/dive) & lateral body roll scaled by suspension stiffness!
    const flex = THREE.MathUtils.lerp(1.45, 0.55, tuning.suspensionStiff);
    const targetPitch = (input.throttle ? 0.032 : 0) + (wantsNitro ? 0.025 : 0) - (input.brake && vFwd > 2 ? 0.048 : 0);
    const targetRoll = THREE.MathUtils.clamp(-nextVLat * 0.0052, -0.1, 0.1) * flex;
    state.bodyPitch = THREE.MathUtils.damp(state.bodyPitch, targetPitch * flex, 9, dt);
    state.bodyRoll = THREE.MathUtils.damp(state.bodyRoll, targetRoll, 9, dt);

    // Automatic 6-speed gearbox
    if (nextVFwd < -1.0) {
      state.gear = -1;
      state.rpmNorm = THREE.MathUtils.clamp(Math.abs(nextVFwd) / 14, 0.18, 0.92);
    } else {
      const speedNorm = Math.min(1, Math.max(0, state.speedMs) / (maxSpeedMs * 1.15));
      const g = Math.min(6, Math.max(1, Math.floor(speedNorm * 5.6) + 1));
      state.gear = g;
      const ratio = GEAR_RATIOS[g];
      const wheelRpm = (state.speedMs / 28) * ratio * 0.68;
      const slipRevBonus = state.isDrifting ? 0.16 : 0;
      const targetRpm = THREE.MathUtils.clamp(0.14 + wheelRpm + slipRevBonus + (wantsNitro ? 0.12 : 0), 0.14, 0.99);
      state.rpmNorm = THREE.MathUtils.damp(state.rpmNorm, targetRpm, 11, dt);
    }

    if (state.gear > this.prevGear && state.rpmNorm > 0.5) {
      state.backfirePulse = 0.9 + tuning.turboBoost * 0.25;
    }
    this.prevGear = state.gear;

    // --- DRIFT DETECTION, COMBO CHAINING & CLIPPING ZONES ---
    const absDeg = Math.abs(state.slipAngleDeg);
    const isSliding = absDeg >= 10.5 && state.speedKmh >= 24 && nextVFwd > 4;
    state.slipRatio = isSliding
      ? THREE.MathUtils.clamp((absDeg - 8) / 48, 0, 1)
      : (input.handbrake && state.speedKmh > 18 ? 0.65 : 0);

    if (isSliding) {
      const curSign = Math.sign(state.slipAngleDeg);
      // Switching drift direction mid-chain boosts multiplier!
      if (state.lastDriftSign !== 0 && curSign !== state.lastDriftSign && state.driftScoreCurrent > 120) {
        state.driftMultiplier = Math.min(8, state.driftMultiplier + 1);
        state.backfirePulse = Math.max(state.backfirePulse, 0.75);
      } else if (!state.isDrifting && this.chainTimeRemaining > 0 && state.driftScoreCurrent > 80) {
        state.driftMultiplier = Math.min(8, state.driftMultiplier + 1);
      }
      state.lastDriftSign = curSign;
      state.isDrifting = true;
      this.chainTimeRemaining = this.maxChainGrace;

      // Score rate scales with speed, drift angle, and nitro!
      const angleMult = THREE.MathUtils.clamp(absDeg / 32, 0.45, 2.3);
      const speedMult = THREE.MathUtils.clamp(state.speedKmh / 68, 0.4, 2.2);
      const pts = 340 * angleMult * speedMult * (wantsNitro ? 1.4 : 1.0) * dt;
      state.driftScoreCurrent += pts;

      if (absDeg > state.maxDriftAngle) state.maxDriftAngle = Math.round(absDeg);

      // Check clipping zones!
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
          // Bank drift combo!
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
