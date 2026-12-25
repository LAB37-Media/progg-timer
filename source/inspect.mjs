// Print the workout timeline only. No device discovery or network output.
import { readFileSync, statSync } from 'node:fs';
import { readPlan, makePlan } from './workout.js';
import { blocksOf, total } from './clock.js';
import { cueList } from './events.js';

const path = process.argv[2] || new URL('../examples/Engine-circuit.png', import.meta.url);
try {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size >= 4 * 1024 * 1024) throw Error();
  const data = readPlan(new Uint8Array(readFileSync(path)).buffer);
  if (!data) throw Error();
  const blocks = blocksOf(makePlan(data));
  console.log(
    JSON.stringify(
      {
        version: 1,
        durationMs: Number.isFinite(total(blocks)) ? total(blocks) * 1000 : null,
        cues: cueList(blocks, data[6]),
      },
      null,
      2,
    ),
  );
} catch {
  console.error('Choose an original Progg Timer PNG under 4 MB.');
  process.exitCode = 1;
}
