import type { KillResult } from '../types.js';
import { getPlatform } from './platform.js';
import { run } from '../utils/exec.js';

/**
 * PIDs that must never be killed: PID 0 (kernel/scheduler), PID 1 (init/launchd
 * on Unix, System Idle on Windows), and portman's own process and its parent
 * (the shell that launched it).
 *
 * @returns a human-readable reason if the PID is off-limits, otherwise null.
 */
export function criticalPidReason(pid: number): string | null {
  if (pid === 0) return 'PID 0 is the kernel/scheduler and cannot be killed.';
  if (pid === 1) return 'PID 1 is the system init process and must never be killed.';
  if (pid === process.pid) {
    return `PID ${pid} is portman itself — refusing to kill the running process.`;
  }
  if (typeof process.ppid === 'number' && pid === process.ppid) {
    return `PID ${pid} is portman's parent process (your shell) — refusing to kill it.`;
  }
  return null;
}

/**
 * Kill a process by PID. On Unix sends SIGTERM first, escalating to SIGKILL
 * when `force` is set. On Windows uses taskkill (with /F for force).
 *
 * Hard-blocks critical PIDs (0, 1, self, parent) regardless of any flag.
 */
export async function killPid(pid: number, force = false): Promise<KillResult> {
  if (!Number.isInteger(pid) || pid <= 0) {
    return { pid, success: false, error: 'Invalid PID.' };
  }

  const critical = criticalPidReason(pid);
  if (critical) {
    return { pid, success: false, error: critical };
  }

  const platform = getPlatform();

  if (platform === 'win32') {
    const args = force ? ['/PID', String(pid), '/F', '/T'] : ['/PID', String(pid)];
    const res = await run('taskkill', args);
    return {
      pid,
      success: res.ok,
      signal: force ? 'F' : undefined,
      error: res.ok ? undefined : cleanError(res.stderr || res.stdout || res.error),
    };
  }

  // Unix
  const signal = force ? '-9' : '-15';
  const res = await run('kill', [signal, String(pid)]);
  return {
    pid,
    success: res.ok,
    signal: force ? 'SIGKILL' : 'SIGTERM',
    error: res.ok ? undefined : cleanError(res.stderr || res.error),
  };
}

function cleanError(msg: string | undefined): string {
  if (!msg) return 'Unknown error.';
  return msg.trim().split(/\r?\n/)[0] || 'Unknown error.';
}
