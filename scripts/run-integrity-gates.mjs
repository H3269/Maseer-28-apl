import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = [
  {
    name: 'Node unit and integration tests',
    args: ['test'],
  },
  {
    name: 'Cloudflare Worker integration and security tests',
    args: ['run', 'test:workers'],
  },
  {
    name: 'Daily content structure and safety validation',
    args: ['run', 'validate:content'],
  },
  {
    name: 'Assistant topic and knowledge-registry validation',
    args: ['run', 'validate:assistant-topics'],
  },
  {
    name: 'Daily content quality and repetition audit',
    args: ['run', 'audit:content-quality'],
  },
];

function runNpm(args) {
  const npmCli = process.env.npm_execpath;
  const command = npmCli ? process.execPath : (process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const commandArgs = npmCli ? [npmCli, ...args] : args;
  return spawnSync(command, commandArgs, {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
    shell: process.platform === 'win32' && !npmCli,
  });
}

const failures = [];
for (const check of checks) {
  process.stdout.write(`\n========== ${check.name} ==========\n`);
  const result = runNpm(check.args);
  if (result.error) {
    process.stderr.write(`${check.name} could not start: ${result.error.message}\n`);
    failures.push(check.name);
  } else if (result.status !== 0) {
    process.stderr.write(`${check.name} failed (exit ${result.status ?? 'unknown'}).\n`);
    failures.push(check.name);
  }
}

if (failures.length > 0) {
  process.stderr.write(`\nINTEGRITY GATE FAILED (${failures.length}/${checks.length}):\n`);
  for (const failure of failures) process.stderr.write(` - ${failure}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`\nPASS: all ${checks.length} canonical integrity groups completed.\n`);
}
