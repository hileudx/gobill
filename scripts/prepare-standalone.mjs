import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const standalone = path.join(root, '.next', 'standalone');
for (const name of ['public']) {
  const src = path.join(root, name);
  const dest = path.join(standalone, name);
  if (fs.existsSync(src)) fs.cpSync(src, dest, { recursive: true, force: true });
}
const staticSrc = path.join(root, '.next', 'static');
const staticDest = path.join(standalone, '.next', 'static');
if (fs.existsSync(staticSrc)) fs.cpSync(staticSrc, staticDest, { recursive: true, force: true });
