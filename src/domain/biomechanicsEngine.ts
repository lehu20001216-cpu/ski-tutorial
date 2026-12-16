import type {
  ActiveEdge,
  BiomechControlParams,
  BiomechSimulationResult,
  ComEccentricity,
  InterpolatedKeyframeResult,
  QuadrantPressure,
  SkeletonPose,
  SkillNode,
  TurnDirection,
} from './types';

export const DEFAULT_GOOFY_NEUTRAL_PARAMS: BiomechControlParams = {
  slopeAngleDeg: 10,
  comForeAft: 0.08,
  comLateral: 0,
  kneeFlexion: 0.42,
  hipHinge: 0.14,
  edgeAngleDeg: 0,
  torsionalTwistDeg: 0,
  upperBodyCounterRotationDeg: 0,
  boardHeadingDeg: 0,
  speedMps: 3.5,
};

const SIDECUT_RADIUS_M = 7.5;
const STANCE_HALF_WIDTH_M = 0.26; // 52 cm stance width
const LATERAL_ECCENTRICITY_SPAN_M = 0.24;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(u: number): number {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
}

function roundTo(v: number, decimals: number): number {
  if (!Number.isFinite(v)) return 0;
  const factor = 10 ** decimals;
  const rounded = Math.round(v * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Interpolates a skill's keyframes across t in [0, 1] using smoothstep interpolation.
 * Pure domain function with clamping for out-of-range t values.
 */
export function interpolateSkillKeyframes(
  skill: SkillNode,
  t: number,
): InterpolatedKeyframeResult {
  const clampedT = clamp(t, 0, 1);
  const kfs = skill.keyframes;

  if (kfs.length === 0) {
    return {
      params: { ...skill.referenceParams },
      phaseLabel: skill.titleZh,
      cue: skill.externalFocusCue,
      activeKeyframeIndex: 0,
    };
  }

  if (kfs.length === 1 || clampedT <= kfs[0].t) {
    return {
      params: { ...kfs[0].params },
      phaseLabel: kfs[0].label,
      cue: kfs[0].cue,
      activeKeyframeIndex: 0,
    };
  }

  const lastIdx = kfs.length - 1;
  if (clampedT >= kfs[lastIdx].t) {
    return {
      params: { ...kfs[lastIdx].params },
      phaseLabel: kfs[lastIdx].label,
      cue: kfs[lastIdx].cue,
      activeKeyframeIndex: lastIdx,
    };
  }

  let idxA = 0;
  for (let i = 0; i < lastIdx; i++) {
    if (clampedT >= kfs[i].t && clampedT <= kfs[i + 1].t) {
      idxA = i;
      break;
    }
  }
  const idxB = idxA + 1;
  const kfA = kfs[idxA];
  const kfB = kfs[idxB];
  const span = kfB.t - kfA.t;
  const localU = span > 0 ? (clampedT - kfA.t) / span : 0;
  const s = smoothstep(localU);

  const a = kfA.params;
  const b = kfB.params;

  const params: BiomechControlParams = {
    slopeAngleDeg: roundTo(lerp(a.slopeAngleDeg, b.slopeAngleDeg, s), 1),
    comForeAft: roundTo(lerp(a.comForeAft, b.comForeAft, s), 3),
    comLateral: roundTo(lerp(a.comLateral, b.comLateral, s), 3),
    kneeFlexion: roundTo(lerp(a.kneeFlexion, b.kneeFlexion, s), 3),
    hipHinge: roundTo(lerp(a.hipHinge, b.hipHinge, s), 3),
    edgeAngleDeg: roundTo(lerp(a.edgeAngleDeg, b.edgeAngleDeg, s), 1),
    torsionalTwistDeg: roundTo(lerp(a.torsionalTwistDeg, b.torsionalTwistDeg, s), 1),
    upperBodyCounterRotationDeg: roundTo(
      lerp(a.upperBodyCounterRotationDeg, b.upperBodyCounterRotationDeg, s),
      1,
    ),
    boardHeadingDeg: roundTo(lerp(a.boardHeadingDeg, b.boardHeadingDeg, s), 1),
    speedMps: roundTo(lerp(a.speedMps, b.speedMps, s), 2),
  };

  const activeKeyframeIndex = localU < 0.5 ? idxA : idxB;
  const activeKf = kfs[activeKeyframeIndex];

  return {
    params,
    phaseLabel: activeKf.label,
    cue: activeKf.cue,
    activeKeyframeIndex,
  };
}

/**
 * Pure pedagogical biomechanical & kinematic proxy model for Phase 1 (Goofy stance).
 * Board-local frame: +X = Nose (right foot), +Y = Up, +Z = Heel edge, -Z = Toe edge.
 */
export function evaluateBiomechanics(
  params: BiomechControlParams,
): BiomechSimulationResult {
  const slope = clamp(params.slopeAngleDeg, 0, 30);
  const foreAft = clamp(params.comForeAft, -1, 1);
  const lateral = clamp(params.comLateral, -1, 1);
  const knee = clamp(params.kneeFlexion, 0, 1);
  const hipHinge = clamp(params.hipHinge, 0, 1);
  const edgeDeg = clamp(params.edgeAngleDeg, -60, 60);
  const twistDeg = clamp(params.torsionalTwistDeg, -15, 15);
  const counterRotDeg = clamp(params.upperBodyCounterRotationDeg, -45, 45);
  const headingDeg = clamp(params.boardHeadingDeg, -120, 120);
  const speed = clamp(params.speedMps, 0, 12);

  // 1. Active edge classification
  const activeEdge: ActiveEdge =
    edgeDeg > 3 ? 'heel' : edgeDeg < -3 ? 'toe' : 'flat';

  // 2. Fore/Aft pressure distribution (Goofy front = right foot)
  const downhillCos = Math.cos(degToRad(headingDeg));
  const slopeGravityBias = Math.sin(degToRad(slope)) * downhillCos * 12;
  const frontFootPressurePct = Math.round(
    clamp(50 + foreAft * 40 + slopeGravityBias, 5, 95),
  );
  const rearFootPressurePct = 100 - frontFootPressurePct;

  // 2b. 4-Quadrant pressure distribution (strictly sums to 100)
  // Positive edgeDeg / lateral -> Heel (+Z); Negative -> Toe (-Z).
  // Positive torsionalTwistDeg -> front foot twists more toward Heel (+Z), rear toward Toe (-Z).
  const edgeLateralBias = clamp(edgeDeg / 45, -1, 1) * 0.32 + lateral * 0.28;
  const twistBias = (twistDeg / 15) * 0.2;
  const frontHeelFrac = clamp(0.5 + edgeLateralBias + twistBias, 0.08, 0.92);
  const rearHeelFrac = clamp(0.5 + edgeLateralBias - twistBias, 0.08, 0.92);

  const frontHeel = Math.round(frontFootPressurePct * frontHeelFrac);
  const frontToe = frontFootPressurePct - frontHeel;
  const rearHeel = Math.round(rearFootPressurePct * rearHeelFrac);
  const rearToe = rearFootPressurePct - rearHeel;

  const quadrantPressure: QuadrantPressure = {
    frontToe,
    frontHeel,
    rearToe,
    rearHeel,
  };

  // 3. Turn direction & estimated effective turn radius
  const absEdge = Math.abs(edgeDeg);
  let turnDirection: TurnDirection = 'straight';
  let turnRadiusM: number | null = null;
  if (absEdge > 3) {
    turnDirection = edgeDeg > 0 ? 'heelside-right' : 'toeside-left';
    const effectiveEdgeRad = degToRad(clamp(absEdge + Math.abs(twistDeg) * 0.25, 4, 65));
    const rawRadius = SIDECUT_RADIUS_M / Math.max(Math.sin(effectiveEdgeRad), 0.1);
    turnRadiusM = Number(clamp(rawRadius, 3.5, 45).toFixed(1));
  }

  // 4. Edge grip score (higher with matched edge angle, flexed knees, centered-forward pressure)
  const idealEdgeForSlope = clamp(12 + slope * 1.15, 10, 48);
  const edgeAdequacy =
    activeEdge === 'flat'
      ? 25
      : clamp(100 - Math.abs(absEdge - idealEdgeForSlope) * 1.8, 25, 100);
  const flexionBonus = 100 - Math.abs(knee - 0.48) * 90;
  const backseatPenalty = frontFootPressurePct < 42 ? (42 - frontFootPressurePct) * 1.6 : 0;
  const edgeGripScore = Math.round(
    clamp(edgeAdequacy * 0.6 + flexionBonus * 0.4 - backseatPenalty, 0, 100),
  );

  // 5. Balance & alignment score
  // Expected lateral lean should align in sign with edgeAngleDeg
  const targetLateral = clamp(edgeDeg / 45, -1, 1);
  const lateralMismatch = Math.abs(lateral - targetLateral);
  const counterRotPenalty = Math.abs(counterRotDeg) * 0.9;
  const hipHingePenalty = hipHinge > 0.35 ? (hipHinge - 0.35) * 65 : 0;
  const stiffLegPenalty = knee < 0.2 ? (0.2 - knee) * 80 : 0;
  const overSquatPenalty = knee > 0.72 ? (knee - 0.72) * 140 : 0;
  const balanceScore = Math.round(
    clamp(
      100 -
        lateralMismatch * 48 -
        counterRotPenalty -
        hipHingePenalty -
        stiffLegPenalty -
        overSquatPenalty,
      0,
      100,
    ),
  );

  // 6. Catch-edge risk model (0..100)
  // Heading = 0° => nose straight downhill.
  // Heading > 0° (nose turned right/heel-side) => rider's heel (+Z) points UPHILL, toe (-Z) points DOWNHILL.
  // Heading < 0° (nose turned left/toe-side) => rider's toe (-Z) points UPHILL, heel (+Z) points DOWNHILL.
  let catchEdgeRisk = 8;
  const absHeading = Math.abs(headingDeg);
  if (absHeading > 20 && speed > 0.8) {
    const downhillIsToe = headingDeg > 0;
    const downhillEdgeEngaged =
      (downhillIsToe && edgeDeg < -4) || (!downhillIsToe && edgeDeg > 4);
    if (downhillEdgeEngaged) {
      catchEdgeRisk += clamp(45 + absEdge * 1.4 + speed * 3.5, 0, 88);
    } else if (absEdge < 5) {
      catchEdgeRisk += clamp(22 + (absHeading / 90) * 28 + speed * 2.2, 0, 58);
    }
  }
  catchEdgeRisk += Math.abs(counterRotDeg) * 0.35;
  if (hipHinge > 0.55) {
    catchEdgeRisk += (hipHinge - 0.55) * 35;
  }
  catchEdgeRisk = Math.round(clamp(catchEdgeRisk, 0, 100));

  // 7. Procedural Goofy FK Skeleton in board-local space
  const skeleton = computeGoofySkeletonPose({
    comForeAft: foreAft,
    comLateral: lateral,
    kneeFlexion: knee,
    hipHinge,
    edgeAngleDeg: edgeDeg,
    torsionalTwistDeg: twistDeg,
    upperBodyCounterRotationDeg: counterRotDeg,
  });

  // 8. Normalized COM eccentricity
  const comEccentricity: ComEccentricity = {
    foreAftRatio: roundTo(clamp(skeleton.com.x / STANCE_HALF_WIDTH_M, -1, 1), 3),
    lateralRatio: roundTo(clamp(skeleton.com.z / LATERAL_ECCENTRICITY_SPAN_M, -1, 1), 3),
  };

  return {
    activeEdge,
    frontFootPressurePct,
    rearFootPressurePct,
    quadrantPressure,
    comEccentricity,
    edgeGripScore,
    balanceScore,
    catchEdgeRisk,
    turnRadiusM,
    turnDirection,
    skeleton,
  };
}

function computeGoofySkeletonPose(input: {
  comForeAft: number;
  comLateral: number;
  kneeFlexion: number;
  hipHinge: number;
  edgeAngleDeg: number;
  torsionalTwistDeg: number;
  upperBodyCounterRotationDeg: number;
}): SkeletonPose {
  const {
    comForeAft,
    comLateral,
    kneeFlexion,
    hipHinge,
    edgeAngleDeg,
    torsionalTwistDeg,
    upperBodyCounterRotationDeg,
  } = input;

  // Bindings / ankles on the board (Goofy: Right foot = +X Nose, Left foot = -X Tail)
  const rightAnkle = { x: STANCE_HALF_WIDTH_M, y: 0.08, z: 0 };
  const leftAnkle = { x: -STANCE_HALF_WIDTH_M, y: 0.08, z: 0 };

  // Knee height and forward/toe-side bend
  const crouchDrop = kneeFlexion * 0.24;
  const kneeY = 0.52 - crouchDrop * 0.55;
  const kneeZBase = Math.min(-0.01, -0.05 - kneeFlexion * 0.14 + comLateral * 0.12);
  const twistOffsetZ = (torsionalTwistDeg / 15) * 0.04;

  const rightKnee = {
    x: rightAnkle.x + comForeAft * 0.06,
    y: kneeY,
    z: kneeZBase + twistOffsetZ,
  };
  const leftKnee = {
    x: leftAnkle.x + comForeAft * 0.06,
    y: kneeY,
    z: kneeZBase - twistOffsetZ,
  };

  // Pelvis position shifts with fore/aft, lateral lean, crouch, and hip hinge (butt sticks out toward +Z heel)
  const pelvisY = 0.94 - crouchDrop;
  const pelvis = {
    x: comForeAft * 0.22,
    y: pelvisY,
    z: comLateral * 0.24 + hipHinge * 0.14,
  };

  // Torso bends forward toward -Z (toe side) when hipHinge is high
  const torsoLength = 0.48;
  const torsoPitchRad = hipHinge * 0.72;
  const chest = {
    x: pelvis.x + comForeAft * 0.04,
    y: pelvis.y + Math.cos(torsoPitchRad) * torsoLength,
    z: pelvis.z - Math.sin(torsoPitchRad) * torsoLength + comLateral * 0.08,
  };

  // Shoulders align with board X axis when counterRotation = 0
  const shoulderHalfWidth = 0.22;
  const rotRad = degToRad(upperBodyCounterRotationDeg);
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);

  const rightShoulder = {
    x: chest.x + shoulderHalfWidth * cosR,
    y: chest.y + 0.02,
    z: chest.z + shoulderHalfWidth * sinR,
  };
  const leftShoulder = {
    x: chest.x - shoulderHalfWidth * cosR,
    y: chest.y + 0.02,
    z: chest.z - shoulderHalfWidth * sinR,
  };

  // Natural balancing arms reacting to comLateral & upperBodyCounterRotationDeg
  // Outward vector along shoulder line: right = (+cosR, +sinR), left = (-cosR, -sinR)
  const armSpread = 0.18 + Math.abs(comLateral) * 0.1;
  const armCounterZ = -comLateral * 0.11;
  const armLift = Math.abs(comLateral) * 0.07 + Math.abs(upperBodyCounterRotationDeg) * 0.0018;

  const rightElbow = {
    x: roundTo(rightShoulder.x + armSpread * cosR, 3),
    y: roundTo(rightShoulder.y - 0.18 + armLift, 3),
    z: roundTo(rightShoulder.z + armSpread * sinR + armCounterZ - 0.05, 3),
  };
  const rightHand = {
    x: roundTo(rightElbow.x + (armSpread * 0.95) * cosR, 3),
    y: roundTo(rightElbow.y - 0.14 + armLift * 0.8, 3),
    z: roundTo(rightElbow.z + (armSpread * 0.95) * sinR + armCounterZ * 0.6 - 0.06, 3),
  };

  const leftElbow = {
    x: roundTo(leftShoulder.x - armSpread * cosR, 3),
    y: roundTo(leftShoulder.y - 0.18 + armLift, 3),
    z: roundTo(leftShoulder.z - armSpread * sinR + armCounterZ - 0.04, 3),
  };
  const leftHand = {
    x: roundTo(leftElbow.x - (armSpread * 0.95) * cosR, 3),
    y: roundTo(leftElbow.y - 0.14 + armLift * 0.8, 3),
    z: roundTo(leftElbow.z - (armSpread * 0.95) * sinR + armCounterZ * 0.6 - 0.04, 3),
  };

  // Head sits above chest
  const head = {
    x: chest.x + comForeAft * 0.02,
    y: chest.y + 0.24,
    z: chest.z - Math.sin(torsoPitchRad) * 0.08,
  };

  // Gaze target: looks ahead along +X (Goofy lead foot), slightly into turn edge, and down when hipHinge is excessive
  const gazeTurnLeadZ = clamp(edgeAngleDeg / 45, -1, 1) * 0.38;
  const gazePitchDropY = hipHinge > 0.35 ? (hipHinge - 0.35) * 0.95 : 0.05;
  const gazeTarget = {
    x: roundTo(head.x + 0.85, 3),
    y: roundTo(Math.max(0.1, head.y - gazePitchDropY), 3),
    z: roundTo(head.z + gazeTurnLeadZ, 3),
  };

  // Approximate Center of Mass (weighted average of pelvis & chest)
  const com = {
    x: Number((pelvis.x * 0.62 + chest.x * 0.38).toFixed(3)),
    y: Number((pelvis.y * 0.62 + chest.y * 0.38).toFixed(3)),
    z: Number((pelvis.z * 0.62 + chest.z * 0.38).toFixed(3)),
  };

  return {
    rightAnkle,
    rightKnee,
    leftAnkle,
    leftKnee,
    pelvis,
    chest,
    rightShoulder,
    leftShoulder,
    rightElbow,
    rightHand,
    leftElbow,
    leftHand,
    head,
    gazeTarget,
    com,
    comGroundProjection: { x: com.x, y: 0.01, z: com.z },
  };
}
