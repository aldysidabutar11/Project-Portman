import chalk from 'chalk';
import { getPlatform } from './platform.js';
import { commandExists } from '../utils/exec.js';

export interface DependencyCheck {
  command: string;
  found: boolean;
  role: string;
}

export interface DoctorReport {
  platform: string;
  nodeVersion: string;
  portmanVersion: string;
  dependencies: DependencyCheck[];
  listFallbacks: string[];
}

/** Commands portman relies on, per platform, with their role. */
function requiredCommands(): Array<{ command: string; role: string }> {
  if (getPlatform() === 'win32') {
    return [
      { command: 'netstat', role: 'list listening ports' },
      { command: 'tasklist', role: 'resolve process names' },
      { command: 'taskkill', role: 'kill processes' },
    ];
  }
  return [
    { command: 'lsof', role: 'list ports (preferred)' },
    { command: 'ss', role: 'list ports (fallback)' },
    { command: 'netstat', role: 'list ports (fallback)' },
    { command: 'kill', role: 'kill processes' },
  ];
}

export async function runDoctorReport(version: string): Promise<DoctorReport> {
  const required = requiredCommands();
  const dependencies: DependencyCheck[] = [];
  for (const { command, role } of required) {
    // Never throws: commandExists swallows errors and returns false.
    const found = await commandExists(command);
    dependencies.push({ command, found, role });
  }

  const available = new Set(
    dependencies.filter((d) => d.found).map((d) => d.command)
  );
  const listFallbacks =
    getPlatform() === 'win32'
      ? available.has('netstat')
        ? ['netstat -ano']
        : []
      : ['lsof', 'ss', 'netstat'].filter((c) => available.has(c));

  return {
    platform: getPlatform(),
    nodeVersion: process.version,
    portmanVersion: version,
    dependencies,
    listFallbacks,
  };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [];
  lines.push(chalk.bold('portman doctor'));
  lines.push('');
  lines.push(`${chalk.bold('Platform')}:        ${report.platform}`);
  lines.push(`${chalk.bold('Node version')}:    ${report.nodeVersion}`);
  lines.push(`${chalk.bold('Portman version')}: ${report.portmanVersion}`);
  lines.push('');
  lines.push(chalk.bold('Dependencies:'));
  for (const dep of report.dependencies) {
    const mark = dep.found ? chalk.green('✓ found  ') : chalk.red('✗ missing');
    lines.push(`  ${mark}  ${dep.command.padEnd(10)} — ${dep.role}`);
  }
  lines.push('');
  if (report.listFallbacks.length > 0) {
    lines.push(
      `${chalk.bold('Available list methods')}: ${report.listFallbacks.join(' → ')}`
    );
  } else {
    lines.push(
      chalk.red('No port-listing command available — listing will not work.')
    );
  }
  return lines.join('\n');
}
