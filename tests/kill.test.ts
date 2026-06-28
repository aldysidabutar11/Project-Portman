import { describe, it, expect } from 'vitest';
import { criticalPidReason, killPid } from '../src/core/kill.js';
import { classifyRisk, canBypassConfirmation } from '../src/core/safety.js';
import type { PortProcess } from '../src/types.js';

function proc(partial: Partial<PortProcess>): PortProcess {
  return {
    port: 3000,
    pid: 1,
    processName: 'node',
    protocol: 'tcp',
    status: 'LISTEN',
    ...partial,
  };
}

describe('critical PID hard-block', () => {
  it('blocks PID 0', () => {
    expect(criticalPidReason(0)).not.toBeNull();
  });

  it('blocks PID 1', () => {
    expect(criticalPidReason(1)).not.toBeNull();
  });

  it('blocks the current process PID', () => {
    expect(criticalPidReason(process.pid)).not.toBeNull();
  });

  it('blocks the parent process PID', () => {
    expect(criticalPidReason(process.ppid)).not.toBeNull();
  });

  it('allows an ordinary PID', () => {
    // A PID very unlikely to be 0/1/self/parent.
    const candidate = 424242;
    expect(criticalPidReason(candidate)).toBeNull();
  });

  it('killPid refuses critical PIDs without ever shelling out', async () => {
    const res = await killPid(1, true);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/init/i);

    const self = await killPid(process.pid, true);
    expect(self.success).toBe(false);
    expect(self.error).toMatch(/portman itself/i);
  });
});

describe('protected matching (case/whitespace/.exe)', () => {
  it('detects svchost.exe as protected', () => {
    expect(classifyRisk(proc({ processName: 'svchost.exe' }))).toBe('protected');
  });

  it('detects postgres.exe as protected', () => {
    expect(classifyRisk(proc({ processName: 'postgres.exe' }))).toBe('protected');
  });

  it('detects "Docker Desktop.exe" as protected', () => {
    expect(classifyRisk(proc({ processName: 'Docker Desktop.exe' }))).toBe(
      'protected'
    );
  });

  it('detects System / SYSTEM as protected regardless of case/whitespace', () => {
    expect(classifyRisk(proc({ processName: 'System' }))).toBe('protected');
    expect(classifyRisk(proc({ processName: '  SYSTEM  ' }))).toBe('protected');
  });
});

describe('canBypassConfirmation', () => {
  it('--force alone does NOT bypass a protected process', () => {
    expect(canBypassConfirmation(true, { force: true })).toBe(false);
  });

  it('--force --yes-i-know bypasses a protected process', () => {
    expect(canBypassConfirmation(true, { force: true, yesIKnow: true })).toBe(
      true
    );
  });

  it('--yes-i-know alone does NOT bypass (force still required)', () => {
    expect(canBypassConfirmation(true, { yesIKnow: true })).toBe(false);
  });

  it('--force bypasses an ordinary (non-protected) process', () => {
    expect(canBypassConfirmation(false, { force: true })).toBe(true);
  });

  it('no flags never bypasses', () => {
    expect(canBypassConfirmation(false, {})).toBe(false);
    expect(canBypassConfirmation(true, {})).toBe(false);
  });
});
