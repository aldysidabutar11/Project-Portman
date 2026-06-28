import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  parseLsof,
  parseSs,
  parseNetstatLinux,
  parseNetstatWindows,
  parseTasklist,
  dedupe,
} from '../src/core/parser.js';
import type { PortProcess } from '../src/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) =>
  readFileSync(join(here, 'fixtures', name), 'utf8');

describe('parseLsof', () => {
  const result = parseLsof(fixture('lsof.txt'));

  it('parses port, pid, processName, protocol and status', () => {
    const node = result.find((p) => p.port === 3000)!;
    expect(node).toBeDefined();
    expect(node.pid).toBe(18292);
    expect(node.processName).toBe('node');
    expect(node.protocol).toBe('tcp');
    expect(node.status).toBe('LISTEN');
  });

  it('handles "*:port" addresses', () => {
    expect(result.find((p) => p.port === 5173)?.processName).toBe('vite');
  });

  it('dedupes the same port/pid seen over IPv4 and IPv6', () => {
    expect(result.filter((p) => p.port === 3000)).toHaveLength(1);
  });

  it('skips malformed lines without crashing', () => {
    expect(result.map((p) => p.port).sort((a, b) => a - b)).toEqual([
      3000, 5173, 5432, 6379,
    ]);
  });
});

describe('parseSs', () => {
  const result = parseSs(fixture('ss.txt'));

  it('extracts process name and pid from the users:(...) field', () => {
    const node = result.find((p) => p.port === 3000)!;
    expect(node.processName).toBe('node');
    expect(node.pid).toBe(18292);
    expect(node.status).toBe('LISTEN');
  });

  it('handles IPv6 [::1]:port addresses', () => {
    expect(result.find((p) => p.port === 6379)?.processName).toBe(
      'redis-server'
    );
  });

  it('skips garbage lines', () => {
    expect(result).toHaveLength(4);
  });
});

describe('parseNetstatLinux', () => {
  const result = parseNetstatLinux(fixture('netstat-linux.txt'));

  it('keeps only LISTEN tcp rows', () => {
    expect(result.map((p) => p.port).sort((a, b) => a - b)).toEqual([
      3000, 5173, 5432, 6379,
    ]);
    // ESTABLISHED and udp rows are excluded.
    expect(result.find((p) => p.port === 51000)).toBeUndefined();
    expect(result.find((p) => p.port === 68)).toBeUndefined();
  });

  it('splits pid/program from the last column', () => {
    const pg = result.find((p) => p.port === 5432)!;
    expect(pg.pid).toBe(7781);
    expect(pg.processName).toBe('postgres');
  });
});

describe('parseNetstatWindows', () => {
  const result = parseNetstatWindows(fixture('netstat-windows.txt'));

  it('parses LISTENING rows and leaves process name unknown', () => {
    const node = result.find((p) => p.port === 3000)!;
    expect(node.pid).toBe(18292);
    expect(node.processName).toBe('unknown');
    expect(node.status).toBe('LISTEN');
  });

  it('ignores ESTABLISHED and malformed rows', () => {
    expect(result.find((p) => p.port === 51000)).toBeUndefined();
    expect(result.map((p) => p.port).sort((a, b) => a - b)).toEqual([
      3000, 5173, 5432, 6379,
    ]);
  });
});

describe('parseTasklist', () => {
  it('parses CSV format and strips .exe', () => {
    const map = parseTasklist(fixture('tasklist.csv'));
    expect(map.get(18292)).toBe('node');
    expect(map.get(7781)).toBe('postgres');
  });

  it('parses table format with spaced image names', () => {
    const map = parseTasklist(fixture('tasklist-table.txt'));
    expect(map.get(18292)).toBe('node');
    expect(map.get(7781)).toBe('SQL Server Windows');
  });
});

describe('dedupe', () => {
  it('removes duplicate protocol/port/pid triples', () => {
    const items: PortProcess[] = [
      { port: 3000, pid: 1, processName: 'node', protocol: 'tcp', status: 'LISTEN' },
      { port: 3000, pid: 1, processName: 'node', protocol: 'tcp', status: 'LISTEN' },
      { port: 3000, pid: 2, processName: 'node', protocol: 'tcp', status: 'LISTEN' },
    ];
    expect(dedupe(items)).toHaveLength(2);
  });
});
