#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import { listPorts, findByPort } from './core/ports.js';
import { formatTable, formatCsv } from './utils/format.js';
import { runInteractive, confirmAndKill } from './interactive.js';
import { runDoctorReport, formatDoctorReport } from './core/doctor.js';
import { classifyRisk } from './core/safety.js';
import type { PortProcess } from './types.js';

const VERSION = '0.1.0';

const program = new Command();

program
  .name('portman')
  .description('Inspect listening localhost ports and kill their processes.')
  .version(VERSION);

interface ListOptions {
  json?: boolean;
  csv?: boolean;
  port?: string;
}

async function doList(options: ListOptions): Promise<void> {
  let ports = await listPorts();

  if (options.port) {
    const wanted = Number.parseInt(options.port, 10);
    if (Number.isFinite(wanted)) {
      ports = ports.filter((p) => p.port === wanted);
    }
  }

  ports.sort((a, b) => a.port - b.port);

  if (options.json) {
    const out = ports.map((p) => ({
      port: p.port,
      pid: p.pid,
      processName: p.processName,
      protocol: p.protocol,
      status: p.status,
      riskLevel: p.riskLevel,
      appType: p.appType,
    }));
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (options.csv) {
    console.log(formatCsv(ports));
    return;
  }

  if (ports.length === 0) {
    console.log('No listening localhost ports found.');
    return;
  }

  console.log(formatTable(ports));
}

program
  .command('list')
  .alias('ls')
  .description('List listening TCP ports.')
  .option('--json', 'Output as a JSON array.')
  .option('--csv', 'Output as CSV.')
  .option('--port <port>', 'Filter to a single port.')
  .action((options: ListOptions) => doList(options));

program
  .command('doctor')
  .description('Check OS dependencies and environment.')
  .action(async () => {
    const report = await runDoctorReport(VERSION);
    console.log(formatDoctorReport(report));
  });

interface KillOptions {
  pid?: string;
  force?: boolean;
  yesIKnow?: boolean;
  dryRun?: boolean;
}

program
  .command('kill [port]')
  .description('Kill the process using a given port (or --pid).')
  .option('--pid <pid>', 'Kill by PID instead of port.')
  .option('--force', 'Skip confirmation for non-protected processes; use SIGKILL/taskkill /F.')
  .option('--yes-i-know', 'Allow killing protected processes without confirmation (with --force).')
  .option('--dry-run', 'Show what would be killed without killing anything.')
  .action(async (port: string | undefined, options: KillOptions) => {
    // Kill by PID.
    if (options.pid) {
      const pid = Number.parseInt(options.pid, 10);
      if (!Number.isFinite(pid)) {
        console.log(chalk.red('Invalid --pid value.'));
        process.exitCode = 1;
        return;
      }
      const all = await listPorts();
      const match = all.find((p) => p.pid === pid);
      const proc: PortProcess = match ?? {
        port: 0,
        pid,
        processName: 'unknown',
        protocol: 'tcp',
        status: '',
      };
      proc.riskLevel = proc.riskLevel ?? classifyRisk(proc);
      await confirmAndKill(proc, {
        force: options.force,
        yesIKnow: options.yesIKnow,
        dryRun: options.dryRun,
      });
      return;
    }

    // Kill by port.
    if (!port) {
      console.log(chalk.red('Provide a port number or use --pid <pid>.'));
      process.exitCode = 1;
      return;
    }
    const portNum = Number.parseInt(port, 10);
    if (!Number.isFinite(portNum)) {
      console.log(chalk.red('Invalid port.'));
      process.exitCode = 1;
      return;
    }

    const matches = await findByPort(portNum);
    if (matches.length === 0) {
      console.log(`No process found using port ${portNum}.`);
      return;
    }

    for (const proc of matches) {
      await confirmAndKill(proc, {
        force: options.force,
        yesIKnow: options.yesIKnow,
        dryRun: options.dryRun,
      });
    }
  });

// Default action: interactive mode when no subcommand is given.
program.action(async () => {
  await runInteractive();
});

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    // @inquirer throws on Ctrl+C / forced close — exit quietly.
    const name = err instanceof Error ? err.name : '';
    if (name === 'ExitPromptError') {
      console.log('');
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error(chalk.red(`Error: ${message}`));
    process.exitCode = 1;
  }
}

void main();
