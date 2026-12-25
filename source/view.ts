import type { Runner } from './runner.svelte.ts';
import { fmt, digits } from './clock.ts';
import { familyOf } from './workout.ts';

const step = (a: number, m: number) => (m === 1 ? String(a) : a + ' / ' + m);
function labelOf({ n, data, plan }: Runner) {
  if (n.kind === 'ready') return 'Get ready';
  if (n.kind === 'done') return 'Time';
  if (n.kind === 'rest') return data[6].length ? 'Rest & rotate' : 'Rest';
  return plan.rounds > 1
    ? 'Work'
    : data[0] === 'For time'
      ? 'For time'
      : data[0] === 'AMRAP'
        ? 'AMRAP'
        : 'Go';
}

export function viewFor(runner: Runner) {
  const { data, phase, blocks, n, position: ms, plan } = runner;
  const multi = data[6].length,
    end = phase === 'done' || n.kind === 'done',
    idle = phase === 'idle' || phase === 'invalid';
  const rest = n.kind === 'rest',
    countdown = n.kind === 'ready',
    preview = phase === 'preview';
  const paused = phase === 'paused' || phase === 'confirm',
    limit = runner.limit;
  const round = idle || countdown ? 0 : end ? plan.rounds - 1 : n.round;
  const assigned = multi && rest ? round + 1 : round;
  const result = end && plan.up && !preview;
  const label = idle
    ? 'Ready'
    : paused
      ? 'Paused'
      : result
        ? ms < limit
          ? 'Finished'
          : 'Time cap'
        : labelOf(runner);
  const next = blocks[n.i + 1];
  const summary =
    (plan.open ? 'No cap' : plan.up ? fmt(plan.work) + ' cap' : fmt(limit) + ' total') +
    (plan.lead ? ' · ' + plan.lead + 's count-in' : ' · No count-in');
  const timing = idle
    ? multi
      ? multi + ' stations · ' + data[4] + (data[4] === 1 ? ' lap' : ' laps')
      : familyOf(data) === 'Rounds'
        ? plan.rounds + (plan.rounds === 1 ? ' round' : ' rounds')
        : plan.up
          ? plan.open
            ? 'No cap'
            : 'Cap ' + fmt(plan.work)
          : data[0] === 'AMRAP'
            ? 'Max rounds'
            : ''
    : end
      ? 'Complete'
      : multi
        ? 'Lap ' +
          step(Math.floor(assigned / multi) + 1, data[4]) +
          ' · ' +
          (rest ? 'Next round ' : 'Round ') +
          step(assigned + 1, plan.rounds)
        : plan.rounds > 1
          ? plan.unit + ' ' + step(round + 1, plan.rounds)
          : plan.up
            ? plan.open
              ? 'No cap'
              : 'Time cap ' + fmt(plan.work)
            : fmt(plan.work) + ' total';

  const context = idle
    ? multi
      ? 'Work per station · ' + fmt(plan.rest) + ' rest'
      : plan.rest
        ? fmt(plan.rest) + ' rest between rounds'
        : 'No rest after the final round'
    : end
      ? result
        ? 'Elapsed time'
        : familyOf(data) === 'Timer'
          ? fmt(plan.work) + ' complete'
          : 'Workout time'
      : paused
        ? countdown
          ? 'Count-in'
          : rest
            ? multi
              ? 'Rest & rotate'
              : 'Rest'
            : plan.up
              ? 'Elapsed time'
              : 'Work remaining'
        : countdown
          ? next.open
            ? 'Count up · No cap'
            : (multi ? 'First station · ' : 'Up next · ') + fmt(next.sec)
          : rest
            ? 'Next · ' + fmt(next.sec) + ' work'
            : next
              ? next.kind === 'work'
                ? 'Next ' + plan.unit.toLowerCase() + ' · ' + fmt(next.sec)
                : 'Next · ' + fmt(next.sec) + (multi ? ' to rotate' : ' rest')
              : plan.up
                ? 'Count up'
                : plan.rounds === 1
                  ? 'Time remaining'
                  : 'Final round';

  const seconds = end
    ? !plan.up && familyOf(data) === 'Timer'
      ? '0:00'
      : fmt(Math.floor(Math.min(ms, limit) - plan.lead + 1e-6))
    : digits(n);
  const task = end ? 'Last station' : idle || countdown ? 'Start at' : rest ? 'Move to' : 'Working at';
  return {
    seconds,
    label,
    timing,
    task,
    summary,
    assigned,
    round,
    context,
    end,
    rest,
    countdown,
    kind: paused ? 'paused' : idle ? 'idle' : n.kind,
  };
}

type Button = [label: string, icon: string];
type Controls = { primary: Button; secondary?: Button; help?: string; end?: boolean };
export function buttonsFor(r: Runner): Controls {
  const { n, phase, previewing, previewPos, previewLength } = r;
  const unit = r.data[0] === 'Stations' ? 'class' : 'timer';
  switch (phase) {
    case 'invalid':
      return { primary: ['Reset to example', 'rotate'] };
    case 'idle':
      return { primary: ['Start', 'play'], secondary: ['Preview', 'rehearse'] };
    case 'preview':
      return {
        primary: previewing
          ? ['Pause', 'pause']
          : previewPos >= previewLength
            ? ['Replay', 'rotate']
            : ['Play', 'play'],
        secondary: ['Exit', 'back'],
      };
    case 'done':
      return { primary: ['Back to ready', 'rotate'] };
    case 'confirm':
      return {
        primary: ['End ' + unit, 'end'],
        secondary: ['Go back', 'back'],
        help: 'End this run and return to Ready?',
      };
    case 'paused':
      return {
        primary: ['Resume', 'play'],
        end: true,
        secondary: n.up ? ['Finish', 'finish'] : r.blocks[n.i + 1] ? ['Skip block', 'next'] : undefined,
        help: r.plan.open
          ? ''
          : fmt(Math.ceil(Math.max(0, r.limit - r.position))) +
            ' left in ' +
            (r.data[6].length ? 'class' : 'workout'),
      };
    case 'playing':
      return {
        primary: ['Pause', 'pause'],
        secondary: n.up
          ? ['Finish', 'finish']
          : n.kind === 'ready'
            ? ['Skip count-in', 'next']
            : ['15 sec', 'add'],
      };
  }
}
