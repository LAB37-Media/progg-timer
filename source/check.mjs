import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Type-check the same scope the browser gets. Infer DOM node types from the template.
export function check(code, html) {
  for (const name of readdirSync('.').filter((path) => /\.m?js$/.test(path)))
    execFileSync(process.execPath, ['--check', name], { stdio: 'inherit' });
  const dir = mkdtempSync(join(tmpdir(), 'progg-timer-'));
  try {
    const ids = Array.from(html.matchAll(/<([a-z0-9]+)\b[^>]*?\sid="([\w-]+)"/g), ([, tag, id]) => {
      const map = ['svg', 'symbol'].includes(tag) ? 'SVGElementTagNameMap' : 'HTMLElementTagNameMap';
      return '"' + id + '": ' + map + '["' + tag + '"];';
    });
    writeFileSync(join(dir, 'timer.js'), code);
    writeFileSync(
      join(dir, 'page.d.ts'),
      [
        'interface TimerNodes {',
        ...ids,
        '}',
        'declare function qrcode(version: number,level: string): {',
        'addData(text: string, type: string): void; make(): void;',
        'getModuleCount(): number; isDark(row: number,col: number): boolean;',
        '};',
      ].join('\n'),
    );
    execFileSync(
      process.execPath,
      [
        resolve('../node_modules/typescript/bin/tsc'),
        '--allowJs',
        '--checkJs',
        '--noEmit',
        '--target',
        'ES2022',
        '--lib',
        'ES2022,DOM,DOM.Iterable',
        '--strict',
        'false',
        'timer.js',
        'page.d.ts',
      ],
      { cwd: dir, stdio: 'inherit' },
    );
    execFileSync(
      process.execPath,
      [
        resolve('../node_modules/typescript/bin/tsc'),
        '--allowJs', '--checkJs', '--noEmit', '--target', 'ES2022',
        '--lib', 'ES2022,WebWorker', '--strict', 'false', 'sw.js',
      ],
      { stdio: 'inherit' },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
