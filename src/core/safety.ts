import type { PortProcess, RiskLevel } from '../types.js';

/**
 * Process names that are likely databases, infrastructure or OS-critical
 * services. Matching is case-insensitive and substring-based so that
 * "com.docker.backend" or "postgres: writer" still match.
 */
export const PROTECTED_PROCESSES: string[] = [
  'postgres',
  'mysql',
  'mysqld',
  'redis-server',
  'docker',
  'dockerd',
  'com.docker',
  'system',
  'launchd',
  'services',
  'svchost',
  'wininit',
  'winlogon',
  'lsass',
];

/** Runtimes/servers that are usually fine to kill but deserve a second look. */
export const CAUTION_PROCESSES: string[] = [
  'python',
  'java',
  'php',
  'ruby',
  'nginx',
  'apache',
  'httpd',
];

/** Dev tooling that is almost always safe to kill. */
export const SAFE_PROCESSES: string[] = [
  'node',
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'deno',
  'vite',
  'next',
];

function normalize(value: string | undefined): string {
  // Lowercase, trim, and drop a trailing .exe (Windows) so that
  // "svchost.exe", "Postgres.EXE" and " System " all match cleanly.
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.exe$/i, '');
}

function haystack(proc: PortProcess): string {
  return `${normalize(proc.processName)} ${normalize(proc.command)}`.trim();
}

function matchesAny(proc: PortProcess, list: string[]): boolean {
  const hay = haystack(proc);
  return list.some((p) => hay.includes(p));
}

/**
 * Classify a process by how dangerous it is to kill. Protected wins over
 * caution, caution over safe. Unknown processes default to "caution" so we
 * err on the side of asking rather than assuming.
 */
export function classifyRisk(proc: PortProcess): RiskLevel {
  if (matchesAny(proc, PROTECTED_PROCESSES)) return 'protected';
  if (matchesAny(proc, SAFE_PROCESSES)) return 'safe';
  if (matchesAny(proc, CAUTION_PROCESSES)) return 'caution';
  return 'caution';
}

export function isProtected(proc: PortProcess): boolean {
  return (proc.riskLevel ?? classifyRisk(proc)) === 'protected';
}

/**
 * Decide whether the kill confirmation prompt may be skipped.
 *
 * - Non-protected processes: `--force` skips the prompt.
 * - Protected processes: `--force` alone is NOT enough; both `--force` and
 *   `--yes-i-know` are required to skip the prompt. Otherwise it always asks.
 */
export function canBypassConfirmation(
  protectedProc: boolean,
  opts: { force?: boolean; yesIKnow?: boolean }
): boolean {
  if (protectedProc) {
    return Boolean(opts.force && opts.yesIKnow);
  }
  return Boolean(opts.force);
}

export function protectedReason(proc: PortProcess): string {
  return `Port ${proc.port} is used by ${proc.processName}. This may be a database or system service.`;
}
