import type { PortProcess } from '../types.js';
import { getPlatform } from './platform.js';
import { commandExists, run } from '../utils/exec.js';
import {
  parseLsof,
  parseNetstatLinux,
  parseNetstatWindows,
  parseSs,
  parseTasklist,
  dedupe,
} from './parser.js';
import { classifyRisk } from './safety.js';
import { detectAppType } from './detect.js';

/** Attach derived fields (riskLevel, appType) to each entry. */
function enrich(ports: PortProcess[]): PortProcess[] {
  for (const p of ports) {
    p.riskLevel = classifyRisk(p);
    const appType = detectAppType(p);
    if (appType) p.appType = appType;
  }
  return ports;
}

/**
 * Collect all TCP ports in LISTEN state across the current platform.
 * Strategy is OS-specific with graceful fallbacks; an empty array is a valid
 * result (no listeners found), distinct from an error.
 */
export async function listPorts(): Promise<PortProcess[]> {
  const platform = getPlatform();
  const ports = platform === 'win32' ? await listWindows() : await listUnix();
  return enrich(ports);
}

async function listUnix(): Promise<PortProcess[]> {
  // 1. Prefer lsof (richest data, works on macOS + Linux).
  if (await commandExists('lsof')) {
    const res = await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN']);
    if (res.ok && res.stdout.trim()) {
      const parsed = parseLsof(res.stdout);
      if (parsed.length) return parsed;
    }
  }

  // 2. Fallback to ss (modern Linux).
  if (await commandExists('ss')) {
    const res = await run('ss', ['-ltnp']);
    if (res.ok && res.stdout.trim()) {
      const parsed = parseSs(res.stdout);
      if (parsed.length) return parsed;
    }
  }

  // 3. Fallback to netstat.
  if (await commandExists('netstat')) {
    const res = await run('netstat', ['-tulpn']);
    if (res.ok && res.stdout.trim()) {
      return parseNetstatLinux(res.stdout);
    }
  }

  return [];
}

async function listWindows(): Promise<PortProcess[]> {
  const res = await run('netstat', ['-ano', '-p', 'tcp']);
  if (!res.ok || !res.stdout.trim()) return [];
  const ports = parseNetstatWindows(res.stdout);
  if (!ports.length) return [];

  // Resolve process names from PIDs via a single tasklist CSV call.
  const names = await resolveWindowsNames();
  for (const p of ports) {
    const name = names.get(p.pid);
    if (name) {
      p.processName = name;
      p.command = name;
    }
  }
  return dedupe(ports);
}

async function resolveWindowsNames(): Promise<Map<number, string>> {
  const res = await run('tasklist', ['/FO', 'CSV', '/NH']);
  if (!res.ok || !res.stdout.trim()) return new Map();
  return parseTasklist(res.stdout);
}

/** Convenience: ports filtered to a single port number. */
export async function findByPort(port: number): Promise<PortProcess[]> {
  const all = await listPorts();
  return all.filter((p) => p.port === port);
}

/** Convenience: find a single entry by PID, if currently listening. */
export async function findByPid(pid: number): Promise<PortProcess | undefined> {
  const all = await listPorts();
  return all.find((p) => p.pid === pid);
}
