import chalk from 'chalk';
import type { PortProcess, RiskLevel } from '../types.js';
import { classifyRisk, isProtected } from '../core/safety.js';

function risk(p: PortProcess): RiskLevel {
  return p.riskLevel ?? classifyRisk(p);
}

function colorRisk(level: RiskLevel, text: string): string {
  switch (level) {
    case 'protected':
      return chalk.red(text);
    case 'caution':
      return chalk.yellow(text);
    default:
      return chalk.green(text);
  }
}

/** Render a list of ports as an aligned table string. */
export function formatTable(ports: PortProcess[]): string {
  const headers = ['PORT', 'PID', 'PROCESS', 'PROTOCOL', 'STATUS', 'RISK'];
  const rows = ports.map((p) => [
    String(p.port),
    String(p.pid),
    p.processName || 'unknown',
    p.protocol,
    p.status || 'LISTEN',
    risk(p),
  ]);

  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => r[i].length))
  );

  const pad = (cells: string[]) =>
    cells.map((c, i) => c.padEnd(widths[i] + 3)).join('').trimEnd();

  const lines: string[] = [];
  lines.push(chalk.bold(pad(headers)));
  ports.forEach((p, idx) => {
    const level = risk(p);
    const line = pad(rows[idx]);
    lines.push(colorRisk(level, line));
  });
  return lines.join('\n');
}

/** A compact single-line label, e.g. "3000 · node · PID 18292 [safe]". */
export function formatChoiceLabel(p: PortProcess): string {
  const level = risk(p);
  const app = p.appType ? ` (${p.appType})` : '';
  const base = `${p.port} · ${p.processName || 'unknown'}${app} · PID ${p.pid}`;
  const tag = ` [${level}]`;
  return colorRisk(level, base + tag);
}

export function formatDetail(p: PortProcess): string {
  const lines = [
    `${chalk.bold('Port')}:     ${p.port}`,
    `${chalk.bold('PID')}:      ${p.pid}`,
    `${chalk.bold('Process')}:  ${p.processName || 'unknown'}`,
    `${chalk.bold('Protocol')}: ${p.protocol}`,
    `${chalk.bold('Status')}:   ${p.status || 'LISTEN'}`,
    `${chalk.bold('Risk')}:     ${colorRisk(risk(p), risk(p))}`,
  ];
  if (p.appType) lines.push(`${chalk.bold('App')}:      ${p.appType}`);
  if (p.address) lines.push(`${chalk.bold('Address')}:  ${p.address}`);
  if (isProtected(p)) {
    lines.push(chalk.red('⚠ Protected: likely a database or system service.'));
  }
  return lines.join('\n');
}

function csvCell(value: string): string {
  // Quote when the cell contains a comma, quote or newline.
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Render ports as valid CSV with a fixed header. */
export function formatCsv(ports: PortProcess[]): string {
  const header = 'port,pid,processName,protocol,status,riskLevel,appType';
  const rows = ports.map((p) =>
    [
      String(p.port),
      String(p.pid),
      p.processName || 'unknown',
      p.protocol,
      p.status || 'LISTEN',
      risk(p),
      p.appType ?? '',
    ]
      .map(csvCell)
      .join(',')
  );
  return [header, ...rows].join('\n');
}
