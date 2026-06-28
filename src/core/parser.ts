import type { PortProcess } from '../types.js';

/**
 * All parsers in this module are pure: they take raw command output and return
 * a list of PortProcess. They never execute commands and never throw on a
 * malformed line — unparseable lines are skipped.
 */

function toInt(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number.parseInt(value.replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Extract the port from an address token such as:
 *   127.0.0.1:3000  |  *:5173  |  [::1]:6379  |  [::]:8080  |  0.0.0.0.5432 (lsof)
 */
function portFromAddress(addr: string): number | null {
  if (!addr) return null;
  // lsof can emit "host:port" or "host.port"; the port is always the last
  // numeric chunk after the final ':' or '.'.
  const colonIdx = addr.lastIndexOf(':');
  const dotIdx = addr.lastIndexOf('.');
  const sepIdx = Math.max(colonIdx, dotIdx);
  if (sepIdx === -1) return null;
  return toInt(addr.slice(sepIdx + 1));
}

/** Remove duplicate (port, pid) pairs, keeping the first occurrence. */
export function dedupe(items: PortProcess[]): PortProcess[] {
  const seen = new Set<string>();
  const out: PortProcess[] = [];
  for (const item of items) {
    const key = `${item.protocol}/${item.port}/${item.pid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Parse `lsof -nP -iTCP -sTCP:LISTEN` output.
 * COMMAND   PID  USER   FD   TYPE  DEVICE SIZE/OFF NODE NAME
 * node    18292  user   23u  IPv4  0x...      0t0  TCP  127.0.0.1:3000 (LISTEN)
 */
export function parseLsof(raw: string): PortProcess[] {
  const lines = raw.split(/\r?\n/);
  const out: PortProcess[] = [];
  for (const line of lines) {
    if (!line.trim() || line.startsWith('COMMAND')) continue;
    const cols = line.trim().split(/\s+/);
    if (cols.length < 9) continue;
    const command = cols[0];
    const pid = toInt(cols[1]);
    // NAME is the last column(s); the address is the token before "(LISTEN)".
    const statusMatch = line.match(/\(([A-Z]+)\)\s*$/);
    const status = statusMatch ? statusMatch[1] : 'LISTEN';
    // Address: token immediately preceding the "(STATUS)" marker, else last token.
    let addressToken = cols[cols.length - 1];
    if (/^\([A-Z]+\)$/.test(addressToken) && cols.length >= 2) {
      addressToken = cols[cols.length - 2];
    }
    const port = portFromAddress(addressToken);
    if (pid === null || port === null) continue;
    out.push({
      port,
      pid,
      processName: command,
      protocol: 'tcp',
      status,
      command,
      address: addressToken,
      raw: line.trim(),
    });
  }
  return dedupe(out);
}

/**
 * Parse `ss -ltnp` output.
 * State  Recv-Q Send-Q Local Address:Port  Peer Address:Port  Process
 * LISTEN 0      128    127.0.0.1:3000       0.0.0.0:*          users:(("node",pid=18292,fd=23))
 */
export function parseSs(raw: string): PortProcess[] {
  const lines = raw.split(/\r?\n/);
  const out: PortProcess[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('State') || trimmed.startsWith('Netid')) continue;
    const cols = trimmed.split(/\s+/);
    // Find the local address column (contains a ':' and a port). For `ss -ltnp`
    // the layout is: State Recv-Q Send-Q Local Peer [Process]. Local is index 3
    // unless a Netid column is present (then +1).
    const hasNetid = /^(tcp|udp)$/i.test(cols[0]);
    const localIdx = hasNetid ? 4 : 3;
    const localAddr = cols[localIdx];
    if (!localAddr) continue;
    const port = portFromAddress(localAddr);
    if (port === null) continue;

    const procMatch = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
    const processName = procMatch ? procMatch[1] : 'unknown';
    const pid = procMatch ? toInt(procMatch[2]) : null;
    if (pid === null) continue;

    out.push({
      port,
      pid,
      processName,
      protocol: 'tcp',
      status: 'LISTEN',
      command: processName,
      address: localAddr,
      raw: trimmed,
    });
  }
  return dedupe(out);
}

/**
 * Parse Linux `netstat -tulpn` output.
 * Proto Recv-Q Send-Q Local Address  Foreign Address  State   PID/Program name
 * tcp   0      0      127.0.0.1:3000  0.0.0.0:*        LISTEN  18292/node
 */
export function parseNetstatLinux(raw: string): PortProcess[] {
  const lines = raw.split(/\r?\n/);
  const out: PortProcess[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    // Only TCP rows; portman tracks TCP LISTEN ports (consistent with lsof/ss).
    if (!trimmed || !/^tcp/i.test(trimmed)) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 6) continue;
    const protocol = 'tcp';
    const localAddr = cols[3];
    const port = portFromAddress(localAddr);
    if (port === null) continue;

    // Keep only LISTEN rows. The PID/Program is the last column.
    if (!cols.includes('LISTEN')) continue;

    const last = cols[cols.length - 1];
    const slashIdx = last.indexOf('/');
    if (slashIdx === -1) continue;
    const pid = toInt(last.slice(0, slashIdx));
    const processName = last.slice(slashIdx + 1) || 'unknown';
    if (pid === null) continue;

    out.push({
      port,
      pid,
      processName,
      protocol,
      status: 'LISTEN',
      command: processName,
      address: localAddr,
      raw: trimmed,
    });
  }
  return dedupe(out);
}

/**
 * Parse Windows `netstat -ano -p tcp` output.
 *   Proto  Local Address      Foreign Address    State        PID
 *   TCP    127.0.0.1:3000     0.0.0.0:0          LISTENING    18292
 * Process name is not present here; it is resolved separately via tasklist.
 */
export function parseNetstatWindows(raw: string): PortProcess[] {
  const lines = raw.split(/\r?\n/);
  const out: PortProcess[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!/^TCP\b/i.test(trimmed)) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 5) continue;
    const localAddr = cols[1];
    const state = cols[3];
    const pid = toInt(cols[4]);
    if (state.toUpperCase() !== 'LISTENING') continue;
    const port = portFromAddress(localAddr);
    if (port === null || pid === null) continue;

    out.push({
      port,
      pid,
      processName: 'unknown',
      protocol: 'tcp',
      status: 'LISTEN',
      address: localAddr,
      raw: trimmed,
    });
  }
  return dedupe(out);
}

/**
 * Parse `tasklist /FI "PID eq <pid>"` (default table format) into a
 * map of pid -> image name.
 *   Image Name      PID Session Name  Session#  Mem Usage
 *   node.exe       18292 Console           1     50,000 K
 */
export function parseTasklist(raw: string): Map<number, string> {
  const map = new Map<number, string>();
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('Image Name') || trimmed.startsWith('===')) continue;
    // CSV format (/FO CSV): "node.exe","18292","Console","1","50,000 K"
    if (trimmed.startsWith('"')) {
      const fields = trimmed.split('","').map((f) => f.replace(/^"|"$/g, ''));
      const name = fields[0];
      const pid = toInt(fields[1]);
      if (pid !== null && name) map.set(pid, stripExe(name));
      continue;
    }
    // Table format: image name may contain spaces; PID is the first standalone integer token.
    const cols = trimmed.split(/\s+/);
    const pidIdx = cols.findIndex((c) => /^\d+$/.test(c));
    if (pidIdx <= 0) continue;
    const pid = toInt(cols[pidIdx]);
    const name = cols.slice(0, pidIdx).join(' ');
    if (pid !== null && name) map.set(pid, stripExe(name));
  }
  return map;
}

function stripExe(name: string): string {
  return name.replace(/\.exe$/i, '');
}
