export const COMMIT_PREFIXES = [
  "whack",
  "unbreak",
  "polish",
  "brainwave",
  "experiment",
  "blueprint",
  "scribble",
  "tune",
  "checkpoint",
] as const;

export type CommitPrefix = (typeof COMMIT_PREFIXES)[number];

export const PREFIX_DESCRIPTIONS: Record<CommitPrefix, string> = {
  whack: "New features",
  unbreak: "Bug fixes",
  polish: "UI/UX improvements",
  brainwave: "AI/ML implementations",
  experiment: "Experiments and prototypes",
  blueprint: "Architecture and refactoring",
  scribble: "Documentation",
  tune: "Performance improvements",
  checkpoint: "Testing and validation",
};

export interface StagedFileStat {
  status: "A" | "M" | "D" | "R" | "C" | "U" | string;
  path: string;
  additions: number;
  deletions: number;
}

export interface DiffSnapshot {
  files: StagedFileStat[];
  diffText: string;
}

export interface ClassificationAlternative {
  prefix: CommitPrefix;
  score: number;
  suggestedMessage: string;
  reasons: string[];
}

export type ConfidenceLevel = "high" | "medium" | "low";

export interface ClassificationResult {
  status: "ok" | "empty" | "only_sensitive";
  prefix: CommitPrefix | null;
  description: string;
  suggestedMessage: string | null;
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  isMixedChanges: boolean;
  subsystems: string[];
  reasons: string[];
  alternatives: ClassificationAlternative[];
  excludedSensitiveFiles: string[];
  analyzedFiles: string[];
  source: "rules" | "gemini+rules";
}

export interface ValidationResult {
  valid: boolean;
  prefix?: CommitPrefix;
  description?: string;
  subject: string;
  reason?: string;
}
