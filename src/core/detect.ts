import type { PortProcess } from '../types.js';

interface AppRule {
  appType: string;
  test: RegExp;
}

/**
 * Best-effort framework detection from the process command / raw line.
 * Order matters: more specific rules come first. Only the command/raw string
 * is inspected — when no command data is available, detection returns
 * undefined and callers fall back to processName.
 */
const RULES: AppRule[] = [
  { appType: 'Next.js', test: /\bnext\b/ },
  { appType: 'Vite', test: /\bvite\b/ },
  { appType: 'NestJS', test: /\bnest\b/ },
  { appType: 'FastAPI/Uvicorn', test: /\buvicorn\b/ },
  { appType: 'Django', test: /manage\.py\s+runserver/ },
  { appType: 'Laravel', test: /artisan\s+serve/ },
  { appType: 'Spring Boot', test: /\bspring\b|java\s+-jar/ },
  { appType: 'Docker', test: /\bdocker\b/ },
];

export function detectAppType(proc: PortProcess): string | undefined {
  const source = `${proc.command ?? ''} ${proc.raw ?? ''}`.toLowerCase();
  if (!source.trim()) return undefined;
  for (const rule of RULES) {
    if (rule.test.test(source)) return rule.appType;
  }
  return undefined;
}
