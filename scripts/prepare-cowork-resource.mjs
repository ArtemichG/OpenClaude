// Cowork VM disk (smol-bin.arm64.img) is a local-only binary, never committed.
// prepare:ui is NOT run for this: copy from an installed OpenClaude/OpenDuet
// release (or OpenClaudeWorkspace reference extract) into build/cowork/.
// If build/cowork/smol-bin.arm64.img already exists, keep it (idempotent).
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const dest = path.join(root, 'build/cowork/smol-bin.arm64.img');
if (fs.existsSync(dest)) { console.log('Cowork disk already present:', dest); process.exit(0); }
const candidates = [
  '/Applications/OpenClaude Desktop.app/Contents/Resources/smol-bin.arm64.img',
  '/Applications/OpenDuet Desktop.app/Contents/Resources/smol-bin.arm64.img',
  path.join(process.env.HOME, 'Developer/OpenClaudeWorkspace/reference/openclaude-original/extracted/runtime-resources/smol-bin.arm64.img'),
];
const source = candidates.find((candidate) => fs.existsSync(candidate));
if (!source) throw new Error('Cowork smol-bin disk not found. Install OpenClaude Desktop 0.3.1 or extract it into build/cowork/smol-bin.arm64.img (local-only, not committed).');
fs.mkdirSync(path.join(root, 'build/cowork'), { recursive: true });
fs.copyFileSync(source, dest);
console.log('Copied Cowork disk from', source);
