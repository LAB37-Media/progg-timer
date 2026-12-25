import { execFileSync } from 'node:child_process';

// Cargo decides where artifacts go, including for per-user target directories.
export function artifact(name, ...args) {
  const lines = execFileSync(
    'cargo',
    [...args, '--locked', '-p', name, '--message-format=json-render-diagnostics'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 8 * 1024 * 1024 },
  );
  for (const line of lines.trim().split('\n')) {
    const item = JSON.parse(line);
    if (
      item.reason === 'compiler-artifact' &&
      item.target.name === name.replaceAll('-', '_') &&
      item.target.kind.includes('cdylib')
    )
      return item;
    if (item.reason === 'compiler-artifact' && item.target.name === name && item.executable) return item;
  }
  throw Error('Missing Cargo artifact for ' + name);
}
