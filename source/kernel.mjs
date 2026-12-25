import { artifact } from './cargo.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const clock = artifact('progg-clock', 'build', '--release', '--target', 'wasm32-unknown-unknown');
const path = clock.filenames.find((name) => name.endsWith('.wasm'));
if (!path) throw Error('Cargo did not produce the WebAssembly clock');
const bytes = readFileSync(path);
if (WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length)
  throw Error('Clock must be self-contained');
mkdirSync('dist', { recursive: true });
const code = 'export const wasm = "' + bytes.toString('base64') + '";\n';
writeFileSync('dist/kernel.ts', code);
console.log('Embedded progg-clock (' + bytes.length + ' bytes)');
