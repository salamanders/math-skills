export type ActDomainId = 'FND' | 'IES' | 'NQ' | 'ALG' | 'FNC' | 'GEO' | 'STP';

export interface DomainMeta {
  id: ActDomainId;
  name: string;
  shortName: string;
  actShareLabel: string;
}

export interface SkillCluster {
  id: string;
  code: string;
  title: string;
  domain: ActDomainId;
  /** Direct expected scored question count out of 41 scored Enhanced ACT items */
  actWeight: number;
  /**
   * 1 = Core Foundations (Grades 4-7)
   * 2 = Early/Core ACT (Grades 8-9)
   * 3 = Mid-Upper ACT (Grades 10-11)
   * 4 = Advanced Frontier (Grades 11-12)
   */
  tier: 1 | 2 | 3 | 4;
  /** Upstream prerequisite cluster IDs in the DAG */
  prereqs: string[];
  summary: string;
  exampleQuestion: string;
  checklist: string[];
}

export interface SkillGraphData {
  domains: DomainMeta[];
  clusters: SkillCluster[];
}

/**
 * 1 = Fast Probe / Layered Screener (~15-25s, clean numbers, structural & fundamental check)
 * 2 = Realistic Enhanced-ACT Confirmation (~45-65s, authentic 4-choice ACT problem)
 */
export type QuestionPhase = 1 | 2;

export type ScreenerPillar =
  | 'func_signs_frac'
  | 'geom_dec_meas'
  | 'alg_factor_exp'
  | 'rate_prop_linear'
  | 'stat_pct_prob';

export interface ChoiceOption {
  label: 'A' | 'B' | 'C' | 'D';
  /** Text/KaTeX math string (delimited with $...$ for inline KaTeX) */
  text: string;
  /** Short machine-readable tag for misconception tracking (null on the correct choice) */
  misconceptionTag: string | null;
  /** Diagnostic explanation shown in the final report if selected or reviewed */
  diagnosticNote: string;
  /** Optional prerequisite/fundamental cluster ID implicated if student picks this specific trap */
  implicatedClusterId?: string;
  /**
   * Factorized distractor signal: true when this wrong choice proves the student DOES understand
   * the primary ACT concept/formula, and ONLY stumbled on the implicated fundamental cluster!
   */
  creditsPrimaryConcept?: boolean;
  /**
   * Factorized distractor signal: true when this wrong choice proves the student executed the
   * secondary arithmetic/fundamental cleanly, and ONLY missed the primary ACT concept/formula.
   */
  creditsSecondarySkill?: boolean;
}

/** Shared optional styling for every plotted curve. */
interface CurveStyle {
  dashed?: boolean;
  accent?: boolean;
}

export type DiagramSpec =
  | {
      kind: 'coord_plot';
      alt: string;
      xRange: [number, number];
      yRange: [number, number];
      curves: Array<
        CurveStyle &
          (
            | { type: 'line'; m: number; b: number }
            | { type: 'parabola' | 'abs'; a: number; h: number; k: number }
            | { type: 'polyline'; points: Array<[number, number]>; closed?: boolean }
            | { type: 'circle'; h: number; k: number; r: number }
          )
      >;
      points?: Array<{ x: number; y: number; label?: string; open?: boolean }>;
    }
  | {
      kind: 'right_triangle';
      alt: string;
      vertices?: [string, string, string];
      sides: [string, string, string];
      angleAt?: { corner: 'bl' | 'tr'; label: string };
    }
  | {
      kind: 'parallel_transversal';
      alt: string;
      lineLabels?: [string, string];
      angleDeg: number;
      topAngles?: Partial<Record<'tl' | 'tr' | 'bl' | 'br', string>>;
      bottomAngles?: Partial<Record<'tl' | 'tr' | 'bl' | 'br', string>>;
    }
  | {
      kind: 'triangle_general';
      alt: string;
      pts: [[number, number], [number, number], [number, number]];
      vertexLabels?: [string, string, string];
      angleLabels?: [string?, string?, string?];
      sideLabels?: [string?, string?, string?];
      extraSegment?: { from: [number, number]; to: [number, number]; label?: string };
    }
  | {
      kind: 'circle_sector';
      alt: string;
      radiusLabel: string;
      centralAngleDeg: number;
      angleLabel: string;
      shadeSector?: boolean;
    }
  | {
      kind: 'solid_3d';
      alt: string;
      shape: 'box' | 'cylinder';
      labels: Record<string, string>;
    }
  | {
      kind: 'data_table';
      caption: string;
      headers: string[];
      rows: string[][];
    };

export interface SymbolicVerificationSpec {
  mode: 'expr' | 'set' | 'tuple';
  symbols?: string[];
  target: string;
  choices: [string, string, string, string];
}

export interface DiagnosticItem {
  id: string;
  clusterId: string;
  /** Optional secondary (typically foundational) cluster jointly exercised by this item */
  secondaryClusterId?: string;
  /** If present, marks this item as an upfront Stage-1 broad layered screener for one of the 5 pillars */
  screenerPillar?: ScreenerPillar;
  phase: QuestionPhase;
  stem: string;
  diagram?: DiagramSpec;
  choices: [ChoiceOption, ChoiceOption, ChoiceOption, ChoiceOption];
  correctIndex: 0 | 1 | 2 | 3;
  solutionSteps: string;
  verification: SymbolicVerificationSpec;
}

export type ResponseKind = 'correct' | 'wrong' | 'rusty' | 'unlearned';

export type QuizStage = 'screener' | 'probe' | 'confirm';

/** One answered question. Everything else (trap tags, notes) is derived from the item + selectedIndex. */
export interface AnsweredRecord {
  itemId: string;
  clusterId: string;
  phase: QuestionPhase;
  stage: QuizStage;
  responseKind: ResponseKind;
  selectedIndex: 0 | 1 | 2 | 3 | null;
}
