import { spawn } from 'node:child_process';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBrowserTestPolicy } from './lib/browserRegressionPolicy.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const browserDirectory = path.join(root, 'tests', 'browser');
const helperPath = path.join(browserDirectory, 'release-notes-test-setup.cjs');
const baseUrl = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173/Maseer28-V1/';
const logDirectory = path.join(os.tmpdir(), 'path28-browser-regression-logs');

function npmInvocation(args) {
  const npmCli = process.env.npm_execpath;
  if (npmCli) return { command: process.execPath, args: [npmCli, ...args] };
  return {
    command: process.platform === 'win32' ? 'npm.cmd' : 'npm',
    args,
  };
}

function collectOutput(stream, chunks, liveOutput = null) {
  stream.setEncoding('utf8');
  let retainedCharacters = 0;
  stream.on('data', (chunk) => {
    chunks.push(chunk);
    retainedCharacters += chunk.length;
    while (retainedCharacters > 4_000_000 && chunks.length > 1) {
      retainedCharacters -= chunks.shift().length;
    }
    if (liveOutput) liveOutput.write(chunk);
  });
}

function startPreviewServer() {
  const invocation = npmInvocation([
    'run', 'preview', '--',
    '--host', '127.0.0.1',
    '--port', '4173',
    '--strictPort',
  ]);
  const child = spawn(invocation.command, invocation.args, {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    shell: process.platform === 'win32' && invocation.command.endsWith('.cmd'),
  });
  const stdout = [];
  const stderr = [];
  let spawnError = null;
  child.on('error', (error) => { spawnError = error; });
  collectOutput(child.stdout, stdout);
  collectOutput(child.stderr, stderr);
  return {
    child,
    getLog: () => stdout.join('') + stderr.join(''),
    getSpawnError: () => spawnError,
  };
}

async function waitForPreview(server) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (server.getSpawnError()) {
      throw new Error(`Preview server could not start: ${server.getSpawnError().message}\n${server.getLog()}`);
    }
    if (server.child.exitCode !== null || server.child.signalCode !== null) {
      throw new Error(`Preview server exited before becoming ready.\n${server.getLog()}`);
    }
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return;
    } catch {
      // The preview server may need a few seconds to bind its local port.
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`Preview server did not become ready within 80 seconds.\n${server.getLog()}`);
}

function runBrowserTest(filePath, policy) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      PATH28_BASE_URL: baseUrl,
    };
    if (policy.preloadReleaseAcknowledgement) {
      const preload = `--require=${helperPath}`;
      env.NODE_OPTIONS = [env.NODE_OPTIONS, preload].filter(Boolean).join(' ');
    }

    const child = spawn(process.execPath, [filePath], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    const stdout = [];
    const stderr = [];
    collectOutput(child.stdout, stdout, process.stdout);
    collectOutput(child.stderr, stderr, process.stderr);

    let timedOut = false;
    let killTimer;
    const timeout = setTimeout(() => {
      timedOut = true;
      terminateProcessTree(child, 'SIGTERM');
      killTimer = setTimeout(() => terminateProcessTree(child, 'SIGKILL'), 20_000);
    }, policy.timeoutMs);

    child.on('error', (error) => {
      clearTimeout(timeout);
      if (killTimer) clearTimeout(killTimer);
      resolve({
        ok: false,
        output: `Could not start test: ${error.message}\n${stdout.join('')}${stderr.join('')}`,
        outputStreamed: false,
      });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timeout);
      if (killTimer) clearTimeout(killTimer);
      const output = stdout.join('') + stderr.join('');
      const timeoutMessage = timedOut
        ? `Timed out after ${Math.round(policy.timeoutMs / 1000)} seconds (signal: ${signal || 'none'}).`
        : null;
      resolve({
        ok: !timedOut && code === 0,
        output: timeoutMessage ? `${timeoutMessage}\n${output}` : output,
        outputStreamed: true,
        timeoutMessage,
        exitCode: code,
        signal,
      });
    });
  });
}

function terminateProcessTree(child, signal) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try { child.kill(signal); } catch { /* The process may already have exited. */ }
  }
}

async function stopPreviewServer(server) {
  if (!server || server.child.exitCode !== null || server.child.signalCode !== null) return;
  terminateProcessTree(server.child, 'SIGTERM');
  await Promise.race([
    new Promise((resolve) => server.child.once('close', resolve)),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  terminateProcessTree(server.child, 'SIGKILL');
}

async function main() {
  const files = (await readdir(browserDirectory))
    .filter((fileName) => fileName.endsWith('.mjs'))
    .sort();
  if (files.length === 0) throw new Error('No browser regression scripts were found.');
  await mkdir(logDirectory, { recursive: true });

  const server = startPreviewServer();
  const failures = [];
  try {
    await waitForPreview(server);
    process.stdout.write(`Browser preview is ready: ${baseUrl}\n`);

    for (const fileName of files) {
      const filePath = path.join(browserDirectory, fileName);
      const policy = getBrowserTestPolicy(fileName);
      process.stdout.write(
        `\n========== ${fileName} (${Math.round(policy.timeoutMs / 1000)}s timeout; `
        + `${policy.preloadReleaseAcknowledgement ? 'acknowledgement preloaded' : 'real modal flow'}) ==========\n`,
      );
      const result = await runBrowserTest(filePath, policy);
      const logPath = path.join(logDirectory, `${fileName}.log`);
      await writeFile(logPath, result.output, 'utf8');
      if (result.output && !result.outputStreamed) process.stdout.write(result.output);
      if (result.timeoutMessage) process.stderr.write(`${result.timeoutMessage}\n`);
      if (!result.ok) {
        failures.push({ fileName, logPath, exitCode: result.exitCode });
        process.stderr.write(`FAILED: ${fileName}; full log: ${logPath}\n`);
      } else {
        process.stdout.write(`PASS: ${fileName}\n`);
      }
    }
  } finally {
    await stopPreviewServer(server);
  }

  if (failures.length > 0) {
    process.stderr.write(`\nBROWSER REGRESSION FAILED (${failures.length}/${files.length}):\n`);
    for (const failure of failures) process.stderr.write(` - ${failure.fileName}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`\nPASS: all ${files.length} browser regression scripts completed sequentially.\n`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  });
}

export { runBrowserTest, waitForPreview };
