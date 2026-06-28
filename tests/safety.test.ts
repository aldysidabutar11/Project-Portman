import { describe, it, expect } from 'vitest';
import { classifyRisk } from '../src/core/safety.js';
import { detectAppType } from '../src/core/detect.js';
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

describe('classifyRisk', () => {
  it('classifies dev tooling as safe', () => {
    expect(classifyRisk(proc({ processName: 'node' }))).toBe('safe');
    expect(classifyRisk(proc({ processName: 'vite' }))).toBe('safe');
  });

  it('classifies runtimes/servers as caution', () => {
    expect(classifyRisk(proc({ processName: 'python' }))).toBe('caution');
    expect(classifyRisk(proc({ processName: 'nginx' }))).toBe('caution');
  });

  it('classifies databases and system services as protected', () => {
    expect(classifyRisk(proc({ processName: 'postgres' }))).toBe('protected');
    expect(classifyRisk(proc({ processName: 'svchost' }))).toBe('protected');
  });

  it('defaults unknown processes to caution', () => {
    expect(classifyRisk(proc({ processName: 'some-random-binary' }))).toBe(
      'caution'
    );
  });
});

describe('detectAppType', () => {
  it('detects frameworks from the command/raw line', () => {
    expect(detectAppType(proc({ command: 'next dev' }))).toBe('Next.js');
    expect(detectAppType(proc({ raw: 'python uvicorn main:app' }))).toBe(
      'FastAPI/Uvicorn'
    );
    expect(
      detectAppType(proc({ command: 'php artisan serve' }))
    ).toBe('Laravel');
  });

  it('returns undefined when no command data is available', () => {
    expect(detectAppType(proc({ command: undefined, raw: undefined }))).toBe(
      undefined
    );
  });
});
