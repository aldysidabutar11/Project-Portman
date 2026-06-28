import { confirm, select } from '@inquirer/prompts';
import chalk from 'chalk';
import type { PortProcess } from './types.js';
import { listPorts, findByPort } from './core/ports.js';
import { killPid, criticalPidReason } from './core/kill.js';
import { isProtected, protectedReason, canBypassConfirmation } from './core/safety.js';
import { formatChoiceLabel, formatDetail } from './utils/format.js';

export interface KillFlowOptions {
  force?: boolean;
  yesIKnow?: boolean;
  dryRun?: boolean;
}

/**
 * Re-scan the port and confirm the PID we are about to kill is still the same
 * process we selected. Guards against the race where a port is recycled to a
 * different process between listing and killing. Only applies to port-based
 * targets (port > 0); PID-only targets skip this.
 *
 * @returns true if it is safe to proceed, false if the caller should abort.
 */
async function recheckPort(proc: PortProcess): Promise<boolean> {
  if (!proc.port || proc.port <= 0) return true;
  const current = await findByPort(proc.port);
  if (current.length === 0) {
    console.log(
      chalk.yellow(`Port ${proc.port} is no longer in use. Aborting for safety.`)
    );
    return false;
  }
  const stillThere = current.some((p) => p.pid === proc.pid);
  if (!stillThere) {
    const newPid = current[0].pid;
    console.log(
      chalk.yellow(
        `Port ${proc.port} is no longer used by PID ${proc.pid}. ` +
          `Current PID is ${newPid}. Aborting for safety.`
      )
    );
    return false;
  }
  return true;
}

/**
 * Shared kill flow with safety prompts. Used by both the interactive TUI and
 * the `kill` command.
 *
 * @param force      skip the normal confirmation for non-protected processes
 * @param yesIKnow   allow bypassing confirmation even for protected processes
 * @param dryRun     show what would happen without killing anything
 */
export async function confirmAndKill(
  proc: PortProcess,
  opts: KillFlowOptions = {}
): Promise<void> {
  // Hard-block critical PIDs first — no flag can override this.
  const critical = criticalPidReason(proc.pid);
  if (critical) {
    console.log(chalk.red(`Refusing to kill: ${critical}`));
    return;
  }

  const protectedProc = isProtected(proc);

  if (protectedProc) {
    console.log(chalk.yellow(`Warning: ${protectedReason(proc)}`));
  }

  if (opts.dryRun) {
    console.log(
      chalk.cyan(
        `[dry-run] Would kill ${proc.processName} (PID ${proc.pid})` +
          (proc.port ? ` on port ${proc.port}` : '') +
          ` — risk: ${proc.riskLevel ?? 'unknown'}` +
          (proc.appType ? `, app: ${proc.appType}` : '') +
          '. No process was killed.'
      )
    );
    return;
  }

  const needConfirm = !canBypassConfirmation(protectedProc, opts);

  if (needConfirm) {
    const message = protectedProc
      ? `Really kill PROTECTED process ${proc.processName} (PID ${proc.pid}) on port ${proc.port}?`
      : `Kill ${proc.processName} (PID ${proc.pid})${proc.port ? ` on port ${proc.port}` : ''}?`;
    const proceed = await confirm({ message, default: false });
    if (!proceed) {
      console.log(chalk.gray('Aborted.'));
      return;
    }
  }

  // Final safety re-check just before the irreversible action.
  if (!(await recheckPort(proc))) return;

  const result = await killPid(proc.pid, opts.force);
  if (result.success) {
    console.log(
      proc.port
        ? chalk.green(`Killed process ${proc.pid} on port ${proc.port}.`)
        : chalk.green(`Killed process ${proc.pid}.`)
    );
  } else {
    console.log(chalk.red(`Failed to kill process ${proc.pid}.`));
    console.log(chalk.red(`Reason: ${result.error ?? 'Unknown error.'}`));
  }
}

/**
 * Interactive TUI: pick a port from a searchable list, view details, confirm
 * and kill, then optionally refresh or exit.
 */
export async function runInteractive(): Promise<void> {
  // Loop so the user can refresh and act on multiple ports in one session.
  for (;;) {
    const ports = await listPorts();

    if (ports.length === 0) {
      console.log('No listening localhost ports found.');
      const again = await confirm({ message: 'Refresh?', default: false });
      if (!again) return;
      continue;
    }

    const sorted = [...ports].sort((a, b) => a.port - b.port);
    const choice = await select<PortProcess | 'refresh' | 'exit'>({
      message: 'Select a port (type to search):',
      choices: [
        ...sorted.map((p) => ({
          name: formatChoiceLabel(p),
          value: p,
        })),
        { name: chalk.cyan('↻ Refresh'), value: 'refresh' as const },
        { name: chalk.gray('✕ Exit'), value: 'exit' as const },
      ],
      pageSize: 15,
    });

    if (choice === 'exit') return;
    if (choice === 'refresh') continue;

    console.log('');
    console.log(formatDetail(choice));
    console.log('');

    await confirmAndKill(choice);

    const again = await confirm({
      message: 'Back to list?',
      default: true,
    });
    if (!again) return;
  }
}
