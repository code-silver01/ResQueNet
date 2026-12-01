import { DiffSnapshot, StagedFileStat } from "./types";

const SAFE_TEMPLATE_PATTERN = /(^|\/)\.env(?:\.[a-z0-9_-]+)?\.(example|sample|template)$/i;

const SENSITIVE_FILE_PATTERNS: RegExp[] = [
  /(^|\/)\.env($|\.(?!example$|sample$|template$))/i,
  /\.(pem|key|p12|pfx|crt|cer|der|jks|keystore)$/i,
  /(^|\/)(id_rsa|id_ed25519|id_ecdsa|id_dsa)(\.pub)?$/i,
  /(^|\/)\.?credentials(\.[a-z0-9]+)?$/i,
  /(^|\/).*secret[s]?.*\.(json|ya?ml|toml|txt|env|ini|conf)$/i,
  /(^|\/)\.?npmrc$/i,
  /(^|\/)resqnet\.db(-shm|-wal)?$/i,
  /\.(sqlite|sqlite3|db)$/i,
  /(^|\/)printed_requests\.txt$/i,
];

const INLINE_SECRET_PATTERNS: RegExp[] = [
  /((?:GEMINI_API_KEY|ELEVENLABS_API_KEY|SESSION_SECRET|AGENT_TOKEN|DEVICE_TOKEN[A-Z0-9_]*|TURSO_AUTH_TOKEN|OPENAI_API_KEY|GITHUB_TOKEN|API_KEY|SECRET_KEY|PRIVATE_KEY|PASSWORD)\s*[:=]\s*["']?)([^\s"'`]{6,})(["']?)/gi,
  /((?:Authorization\s*:\s*)?Bearer\s+)([A-Za-z0-9._\-]{8,})/gi,
  /\b(sk_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export function isSensitiveFilePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/").trim();
  if (!normalized) return false;
  if (SAFE_TEMPLATE_PATTERN.test(normalized)) return false;
  return SENSITIVE_FILE_PATTERNS.some((re) => re.test(normalized));
}

export function redactSecrets(input: string): string {
  let out = input;
  out = out.replace(INLINE_SECRET_PATTERNS[0], "$1[REDACTED_SECRET]$3");
  out = out.replace(INLINE_SECRET_PATTERNS[1], "$1[REDACTED_TOKEN]");
  out = out.replace(INLINE_SECRET_PATTERNS[2], "[REDACTED_TOKEN]");
  out = out.replace(INLINE_SECRET_PATTERNS[3], "[REDACTED_PRIVATE_KEY]");
  return out;
}

/**
 * Excludes sensitive files from `files` and strips their sections from `diffText`,
 * then scrubs inline credentials/keys from remaining hunks.
 */
export function filterSensitiveSnapshot(snapshot: DiffSnapshot): {
  safeFiles: StagedFileStat[];
  excludedSensitiveFiles: string[];
  safeDiffText: string;
} {
  const safeFiles: StagedFileStat[] = [];
  const excludedSensitiveFiles: string[] = [];

  for (const file of snapshot.files) {
    if (isSensitiveFilePath(file.path)) {
      excludedSensitiveFiles.push(file.path);
    } else {
      safeFiles.push(file);
    }
  }

  const excludedSet = new Set(excludedSensitiveFiles.map((f) => f.replace(/\\/g, "/")));

  const safeChunks: string[] = [];
  const sections = snapshot.diffText.split(/(?=^diff --git )/m);
  for (const section of sections) {
    if (!section.trim()) continue;
    const headerMatch = section.match(/^diff --git a\/(.+?) b\/(.+?)\r?\n/);
    const targetPath = headerMatch ? headerMatch[2].replace(/\\/g, "/") : "";
    if (targetPath && (excludedSet.has(targetPath) || isSensitiveFilePath(targetPath))) {
      continue;
    }
    safeChunks.push(redactSecrets(section));
  }

  return {
    safeFiles,
    excludedSensitiveFiles,
    safeDiffText: safeChunks.join("\n"),
  };
}
