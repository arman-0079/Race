import * as THREE from 'three';
import { createCarModel, type CarRig } from './carModel';
import type { ProceduralTexturePack } from './textures';
import type { TougeTrack } from './track';
import { DEFAULT_TUNING, type CarId, type TuningConfig } from './types';

export interface RivalTelemetry {
  active: boolean;
  score: number;
  gapMeters: number;       // positive = player leads
  distanceToPlayer: number;
  tandemActive: boolean;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rearL: THREE.Vector3;
  rearR: THREE.Vector3;
  slipRatio: number;
  isDrifting: boolean;
}

export class RivalAI {
  public rig: CarRig;
  public active = false;
  public score = 0;

  private track: TougeTrack;
  private isSoftwareGl: boolean;
  private sampleFloat = 0;
  private laneOffset = 2.6;
  private targetLane = 2.6;
  private speedMs = 26;
  private slipAngleRad = 0;
  private heading = 0;
  private steerVisual = 0;
  private backfirePulse = 0;
  private braking = false;
  private isDrifting = false;
  private slipRatio = 0;
  private lapCount = 1;
  private lastProgress = 0;
  private prevSlipSign = 0;

  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public rearL = new THREE.Vector3();
  public rearR = new THREE.Vector3();

  private _tmpRight = new THREE.Vector3();

  constructor(
    rivalCarId: CarId,
    textures: ProceduralTexturePack,
    track: TougeTrack,
    maxAnisotropy: number,
    isSoftwareGl: boolean
  ) {
    this.track = track;
    this.isSoftwareGl = isSoftwareGl;

    const rivalTuning: TuningConfig = {
      ...DEFAULT_TUNING,
      paintColor: rivalCarId === 'r34' ? '#c81f2d' : '#0ea5e9',
      accentColor: '#f8fafc',
      paintFinish: 'forged',
      livery: rivalCarId === 'r34' ? 'rising_sun' : 'drift_spec',
      rimFinish: 'white',
      wheelStyle: 'mesh',
      hoodStyle: 'vented',
      wingStyle: 'gt',
      exhaustStyle: 'blast',
      splitterStyle: 'race',
      windowTint: 'dark',
      underglow: rivalCarId === 'r34' ? '#ff2e6a' : '#00d8ff',
      rideHeight: -0.07,
      camber: 6.5,
    };

    this.rig = createCarModel(rivalCarId, textures, rivalTuning, maxAnisotropy, isSoftwareGl);
    this.rig.root.visible = false;
    this.rig.headlightSpotL.visible = false;
    this.rig.headlightSpotR.visible = false;
  }

  public setActive(active: boolean) {
    this.active = active;
    this.rig.root.visible = active;
    const enableSpots = active && !this.isSoftwareGl;
    this.rig.headlightSpotL.visible = enableSpots;
    this.rig.headlightSpotR.visible = enableSpots;
  }

  public reset(playerStartIndex: number) {
    const n = this.track.samples.length;
    // Place rival slightly ahead and offset in adjacent lane for a dramatic rolling touge battle launch
    this.sampleFloat = (playerStartIndex + 4.2) % n;
    this.laneOffset = 2.6;
    this.targetLane = 2.6;
    this.speedMs = 20;
    this.slipAngleRad = 0;
    this.steerVisual = 0;
    this.score = 0;
    this.lapCount = 1;
    this.lastProgress = this.sampleFloat / n;
    this.prevSlipSign = 0;
    this.braking = false;
    this.isDrifting = false;
    this.slipRatio = 0;
    this.backfirePulse = 0;

    const idx = Math.floor(this.sampleFloat) % n;
    const sp = this.track.samples[idx];
    this.heading = Math.atan2(-sp.tangent.x, -sp.tangent.z);
    this.position.copy(sp.position).addScaledVector(sp.right, this.laneOffset);
    this.position.y = sp.position.y + Math.sin(sp.bank) * this.laneOffset;
    this.velocity.set(sp.tangent.x * this.speedMs, 0, sp.tangent.z * this.speedMs);
    this.syncRig(0, 0.7);
  }

  public update(
    dt: number,
    elapsedTime: number,
    playerPos: THREE.Vector3,
    playerProgress: number,
    playerLap: number,
    playerIsDrifting: boolean,
    nightFactor: number,
    gripMult: number
  ): RivalTelemetry {
    if (!this.active) {
      return {
        active: false,
        score: 0,
        gapMeters: 0,
        distanceToPlayer: 999,
        tandemActive: false,
        position: this.position,
        velocity: this.velocity,
        rearL: this.rearL,
        rearR: this.rearR,
        slipRatio: 0,
        isDrifting: false,
      };
    }

    const n = this.track.samples.length;
    const curIdx = ((Math.floor(this.sampleFloat) % n) + n) % n;
    const lookIdx1 = (curIdx + 6) % n;
    const lookIdx2 = (curIdx + 12) % n;

    const sp = this.track.samples[curIdx];
    const sp1 = this.track.samples[lookIdx1];
    const sp2 = this.track.samples[lookIdx2];

    // Measure upcoming signed curvature for realistic braking + drift initiation
    const cross1 = sp.tangent.x * sp1.tangent.z - sp.tangent.z * sp1.tangent.x;
    const cross2 = sp.tangent.x * sp2.tangent.z - sp.tangent.z * sp2.tangent.x;
    const signedCurv = cross1 * 0.6 + cross2 * 0.4;
    const absCurv = Math.abs(signedCurv);

    // Track lap progression
    const rivalProgress = curIdx / n;
    if (this.lastProgress > 0.85 && rivalProgress < 0.15) {
      this.lapCount += 1;
    }
    this.lastProgress = rivalProgress;

    // Signed gap along track in meters (positive = player is ahead of rival)
    const totalPlayerProg = playerLap + playerProgress;
    const totalRivalProg = this.lapCount + rivalProgress;
    const progDiff = totalPlayerProg - totalRivalProg;
    const approxTrackLen = n * 4.15;
    const gapMeters = progDiff * approxTrackLen;

    // Gentle rubber-banding so battles stay wheel-to-wheel and exciting
    const rubberBand = THREE.MathUtils.clamp(gapMeters * 0.12, -7.5, 9.5);

    // Target corner speed drops cleanly for hairpins, flies on straights
    const cornerSpeed = THREE.MathUtils.lerp(42.0, 22.0, THREE.MathUtils.clamp(absCurv * 2.25, 0, 1));
    const targetSpeed = THREE.MathUtils.clamp((cornerSpeed + rubberBand) * (0.9 + gripMult * 0.1), 16, 49);

    this.braking = targetSpeed < this.speedMs - 2.2;
    const accelRate = this.braking ? 14.5 : 10.5;
    this.speedMs = THREE.MathUtils.damp(this.speedMs, targetSpeed, accelRate * 0.25, dt);

    // Shift smoothly toward the outside drift line in corners
    if (absCurv > 0.08) {
      this.targetLane = THREE.MathUtils.clamp(-Math.sign(signedCurv) * 2.8, -3.6, 3.6);
    } else {
      this.targetLane = Math.sin(elapsedTime * 0.45) * 1.4;
    }
    this.laneOffset = THREE.MathUtils.damp(this.laneOffset, this.targetLane, 2.2, dt);

    // Advance along spline arc length
    const nextIdx = (curIdx + 1) % n;
    const segLen = Math.max(0.5, sp.position.distanceTo(this.track.samples[nextIdx].position));
    this.sampleFloat = (this.sampleFloat + (this.speedMs * dt) / segLen) % n;

    const newIdx = ((Math.floor(this.sampleFloat) % n) + n) % n;
    const frac = this.sampleFloat - Math.floor(this.sampleFloat);
    const sa = this.track.samples[newIdx];
    const sb = this.track.samples[(newIdx + 1) % n];

    // Interpolated road center & tangent
    const cx = THREE.MathUtils.lerp(sa.position.x, sb.position.x, frac);
    const cy = THREE.MathUtils.lerp(sa.position.y, sb.position.y, frac);
    const cz = THREE.MathUtils.lerp(sa.position.z, sb.position.z, frac);
    const tx = THREE.MathUtils.lerp(sa.tangent.x, sb.tangent.x, frac);
    const tz = THREE.MathUtils.lerp(sa.tangent.z, sb.tangent.z, frac);
    const rx = THREE.MathUtils.lerp(sa.right.x, sb.right.x, frac);
    const rz = THREE.MathUtils.lerp(sa.right.z, sb.right.z, frac);
    const bank = THREE.MathUtils.lerp(sa.bank, sb.bank, frac);

    this.position.set(cx + rx * this.laneOffset, cy + Math.sin(bank) * this.laneOffset, cz + rz * this.laneOffset);
    this.velocity.set(tx * this.speedMs, 0, tz * this.speedMs);

    // Compute convincing sideways drift slip angle when sweeping corners
    const baseHeading = Math.atan2(-tx, -tz);
    const targetSlip =
      absCurv > 0.055 && this.speedMs > 14
        ? THREE.MathUtils.clamp(-signedCurv * 2.15, -0.78, 0.78)
        : 0;
    this.slipAngleRad = THREE.MathUtils.damp(this.slipAngleRad, targetSlip, 4.2, dt);
    this.heading = baseHeading + this.slipAngleRad;

    const absSlipDeg = Math.abs(THREE.MathUtils.radToDeg(this.slipAngleRad));
    this.isDrifting = absSlipDeg >= 10 && this.speedMs > 12;
    this.slipRatio = this.isDrifting ? THREE.MathUtils.clamp((absSlipDeg - 8) / 42, 0, 1) : 0;

    // Trigger exhaust pop on drift transition
    const slipSign = Math.sign(this.slipAngleRad);
    if (this.isDrifting && this.prevSlipSign !== 0 && slipSign !== this.prevSlipSign) {
      this.backfirePulse = 0.85;
    }
    this.prevSlipSign = this.isDrifting ? slipSign : 0;
    this.backfirePulse = Math.max(0, this.backfirePulse - dt * 4.2);

    // Simulated rival drift score accumulation
    if (this.isDrifting) {
      const angFactor = THREE.MathUtils.clamp(absSlipDeg / 32, 0.45, 2.0);
      const spdFactor = THREE.MathUtils.clamp((this.speedMs * 3.6) / 72, 0.5, 1.9);
      this.score += 315 * angFactor * spdFactor * dt;
    }

    // Counter-steering front wheels visually
    const targetSteer = THREE.MathUtils.clamp(-this.slipAngleRad * 0.72, -0.62, 0.62);
    this.steerVisual = THREE.MathUtils.damp(this.steerVisual, targetSteer, 9.0, dt);

    // Rear tire world positions for smoke / rain spray
    const spec = this.rig.spec;
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    this._tmpRight.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
    const halfTrack = spec.trackWidth * 0.5;
    const rearOff = spec.wheelBase * 0.5;

    this.rearL.set(
      this.position.x - fx * rearOff - this._tmpRight.x * halfTrack,
      this.position.y,
      this.position.z - fz * rearOff - this._tmpRight.z * halfTrack
    );
    this.rearR.set(
      this.position.x - fx * rearOff + this._tmpRight.x * halfTrack,
      this.position.y,
      this.position.z - fz * rearOff + this._tmpRight.z * halfTrack
    );

    this.syncRig(dt, nightFactor);
    this.rig.updateVolumetrics(elapsedTime, this.braking, nightFactor, false);

    const distToPlayer = this.position.distanceTo(playerPos);
    this.rig.setLodDistance(distToPlayer);
    const tandemActive = playerIsDrifting && distToPlayer < 16.5;

    return {
      active: true,
      score: Math.round(this.score),
      gapMeters,
      distanceToPlayer: distToPlayer,
      tandemActive,
      position: this.position,
      velocity: this.velocity,
      rearL: this.rearL,
      rearR: this.rearR,
      slipRatio: this.slipRatio,
      isDrifting: this.isDrifting,
    };
  }

  private syncRig(dt: number, nightFactor: number) {
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.set(0, this.heading, 0);
    const roll = THREE.MathUtils.clamp(-this.slipAngleRad * 0.085, -0.08, 0.08);
    const pitch = this.braking ? -0.035 : 0.02;
    this.rig.bodyGroup.rotation.set(pitch, 0, roll);

    const wheelSpin = (this.speedMs * dt) / (this.rig.wheels[0]?.radius || 0.34);
    this.rig.updateWheels(this.steerVisual, wheelSpin, 6.5, -0.07);
    this.rig.setLights(this.braking, false, nightFactor);
    this.rig.setExhaustFlames(this.backfirePulse, false);
  }

  public dispose() {
    this.rig.dispose();
  }
}
