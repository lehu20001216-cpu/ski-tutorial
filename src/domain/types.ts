export type AppModuleId =
  | 'curriculum'
  | 'lesson3d'
  | 'biomechLab'
  | 'diagnostics'
  | 'transfer';

export type CasiStageId = 'basics' | 'sliding' | 'control' | 'turning' | 'flow';

export type SkillBookmarkStatus = 'unseen' | 'studied' | 'focus';

export type CompareMode = 'standard' | 'error' | 'sideBySide';

export type PlaybackSpeed = 0.25 | 0.5 | 1;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Controllable biomechanical & riding parameters in Board-Local Frame (Goofy).
 * +X = Nose (right foot), +Y = Up, +Z = Heel edge, -Z = Toe edge.
 */
export interface BiomechControlParams {
  /** Slope pitch angle in degrees [0, 30] */
  slopeAngleDeg: number;
  /** Fore/Aft COM shift [-1 (rear/left foot) .. +1 (front/right foot)] */
  comForeAft: number;
  /** Lateral COM lean [-1 (toe edge/-Z) .. +1 (heel edge/+Z)] */
  comLateral: number;
  /** Knee & ankle flexion [0 (stiff) .. 1 (deep crouch)] */
  kneeFlexion: number;
  /** Waist bend / hip hinge [0 (upright) .. 1 (broken at waist)] */
  hipHinge: number;
  /** Board edge angle in degrees [-60 (toe) .. +60 (heel)] */
  edgeAngleDeg: number;
  /** Front foot twist relative to rear foot [-15 .. +15] deg */
  torsionalTwistDeg: number;
  /** Upper body counter-rotation relative to board [-45 .. +45] deg */
  upperBodyCounterRotationDeg: number;
  /** Board heading relative to fall line [-90 (left traverse) .. +90 (right traverse)] */
  boardHeadingDeg: number;
  /** Riding speed in m/s [0, 12] */
  speedMps: number;
}

export interface SkeletonPose {
  /** Right foot (Goofy lead / nose) */
  rightAnkle: Vec3;
  rightKnee: Vec3;
  /** Left foot (Goofy trailing / tail) */
  leftAnkle: Vec3;
  leftKnee: Vec3;
  pelvis: Vec3;
  chest: Vec3;
  rightShoulder: Vec3;
  leftShoulder: Vec3;
  /** Balancing arms reacting to lateral COM and upper-body counter-rotation */
  rightElbow: Vec3;
  rightHand: Vec3;
  leftElbow: Vec3;
  leftHand: Vec3;
  head: Vec3;
  /** Vision / gaze lead target in board-local frame */
  gazeTarget: Vec3;
  /** Center of Mass in board-local frame */
  com: Vec3;
  /** Vertical projection of COM onto the board plane (y = 0) */
  comGroundProjection: Vec3;
}

export interface QuadrantPressure {
  frontToe: number;
  frontHeel: number;
  rearToe: number;
  rearHeel: number;
}

export interface ComEccentricity {
  /** Normalized fore/aft COM offset [-1 (tail/left) .. +1 (nose/right)] */
  foreAftRatio: number;
  /** Normalized lateral COM offset [-1 (toe/-Z) .. +1 (heel/+Z)] */
  lateralRatio: number;
}

export type ActiveEdge = 'heel' | 'toe' | 'flat';
export type TurnDirection = 'heelside-right' | 'toeside-left' | 'straight';

export interface BiomechSimulationResult {
  activeEdge: ActiveEdge;
  /** Percentage of weight on front (right) foot [0..100] */
  frontFootPressurePct: number;
  /** Percentage of weight on rear (left) foot [0..100] */
  rearFootPressurePct: number;
  /** 4-quadrant pressure distribution summing strictly to 100 */
  quadrantPressure: QuadrantPressure;
  /** Normalized COM eccentricity relative to board center */
  comEccentricity: ComEccentricity;
  /** Edge grip quality [0..100] */
  edgeGripScore: number;
  /** Posture alignment & balance score [0..100] */
  balanceScore: number;
  /** Risk of catching the downhill edge [0..100] */
  catchEdgeRisk: number;
  /** Estimated turn radius in meters (null when going straight) */
  turnRadiusM: number | null;
  turnDirection: TurnDirection;
  /** Procedural 3D skeleton coordinates driven by params */
  skeleton: SkeletonPose;
}

export interface SkillKeyframe {
  /** Normalized timeline position [0..1] */
  t: number;
  label: string;
  cue: string;
  params: BiomechControlParams;
}

export interface InterpolatedKeyframeResult {
  params: BiomechControlParams;
  phaseLabel: string;
  cue: string;
  activeKeyframeIndex: number;
}

export interface SkillNode {
  id: string;
  stage: CasiStageId;
  stageLabel: string;
  titleZh: string;
  titleEn: string;
  prerequisites: string[];
  /** External-focus cue for on-snow transfer */
  externalFocusCue: string;
  /** Observable Knowledge of Results target on snow */
  krGoal: string;
  /** Recommended slope range in degrees */
  recommendedSlopeDeg: [number, number];
  /** Reference neutral/target parameters for 3D demo & lab preset */
  referenceParams: BiomechControlParams;
  /** Common beginner error parameters for side-by-side comparison */
  commonErrorParams: BiomechControlParams;
  commonErrorLabel: string;
  /** Keyframes for Module 2 playback & step-by-step analysis */
  keyframes: SkillKeyframe[];
  /** Linked fault IDs most relevant to this skill */
  relatedFaultIds: string[];
}

export interface StageBookmarkStats {
  stage: CasiStageId;
  stageLabel: string;
  total: number;
  studiedCount: number;
  focusCount: number;
}

export type FaultSeverity = 'low' | 'medium' | 'high';

export interface FaultDefinition {
  id: string;
  titleZh: string;
  titleEn: string;
  severity: FaultSeverity;
  /** Knowledge of Performance: what the body is doing wrong */
  kpFeedback: string;
  /** Knowledge of Results: what happens to the board/trajectory */
  krFeedback: string;
  /** Biomechanical root cause */
  rootCause: string;
  /** Actionable on-snow corrective drill */
  correctiveDrill: string;
  /** Representative biomechanical error pose for 3D reproduction */
  exampleErrorParams: BiomechControlParams;
  /** Matching on-snow symptom tags for reverse lookup */
  symptomTags: string[];
  /** Pure predicate checking whether current params trigger this fault */
  detect: (params: BiomechControlParams, sim: BiomechSimulationResult) => boolean;
}

export interface SymptomOption {
  id: string;
  labelZh: string;
  descriptionZh: string;
  faultIds: string[];
}

export interface SymptomMatchResult {
  fault: FaultDefinition;
  matchedSymptomIds: string[];
  matchedSymptomLabels: string[];
  score: number;
}

export interface PocketFieldAidRedLine {
  faultId: string;
  titleZh: string;
  titleEn: string;
  kpWarningZh: string;
  krRiskZh: string;
  correctiveDrillZh: string;
  errorParams: BiomechControlParams;
}

export interface PocketFieldAid {
  skillId: string;
  stageLabel: string;
  titleZh: string;
  titleEn: string;
  recommendedSlopeDeg: [number, number];
  /** 1. Core External-Focus Mantra */
  mantraZh: string;
  /** 2. 3 Actionable On-Snow Cues derived from keyframes & biomechanics */
  actionableCues: [string, string, string];
  /** 3. 1 Catch-Edge Red Line derived from the skill's primary associated fault */
  redLine: PocketFieldAidRedLine;
  /** Observable KR target for self-check on snow */
  krGoalZh: string;
}
