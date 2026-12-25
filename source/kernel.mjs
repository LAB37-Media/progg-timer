import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const target = 'wasm32-unknown-unknown';
execFileSync('cargo', ['build', '--locked', '-p', 'progg-clock', '--release', '--target', target], {
  stdio: 'inherit',
});
const bytes = readFileSync(
  resolve(process.env.CARGO_TARGET_DIR || 'target', target, 'release/progg_clock.wasm'),
);
if (WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length)
  throw Error('Clock must be self-contained');
mkdirSync('dist', { recursive: true });
const code = 'export const wasm = "' + bytes.toString('base64') + '";\n';
writeFileSync('dist/kernel.ts', code);
console.log('Embedded progg-clock (' + bytes.length + ' bytes)');
