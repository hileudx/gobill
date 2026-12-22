import path from 'node:path';
import { spawn } from 'node:child_process';
import nextEnv from '@next/env';
const { loadEnvConfig } = nextEnv;

const root = process.cwd();
loadEnvConfig(root);
const env = {
  ...process.env,
  HOSTNAME: '0.0.0.0',
  GOBILL_DATA_DIR: process.env.GOBILL_DATA_DIR || path.join(root, 'data'),
};
const child = spawn(process.execPath, [path.join(root, '.next', 'standalone', 'server.js')], {
  cwd: root,
  env,
  stdio: 'inherit',
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
