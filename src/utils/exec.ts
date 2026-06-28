import { execa } from 'execa';

export interface ExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  error?: string;
}

/**
 * Run a command and capture its output. Never throws on a non-zero exit code;
 * callers decide what to do with `ok`/`exitCode`. Throws are converted to a
 * failed ExecResult so the rest of the app can rely on a single shape.
 */
export async function run(
  command: string,
  args: string[] = [],
  options: { timeout?: number } = {}
): Promise<ExecResult> {
  try {
    const result = await execa(command, args, {
      reject: false,
      timeout: options.timeout ?? 10_000,
      stripFinalNewline: false,
      windowsHide: true,
    });
    return {
      ok: result.exitCode === 0,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      exitCode: result.exitCode ?? null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, stdout: '', stderr: '', exitCode: null, error: message };
  }
}

/**
 * Returns true if a binary is resolvable on PATH (best-effort, cross-platform).
 */
export async function commandExists(command: string): Promise<boolean> {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const result = await run(probe, [command], { timeout: 4_000 });
  return result.ok && result.stdout.trim().length > 0;
}
