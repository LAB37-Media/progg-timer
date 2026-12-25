import type { Plan } from './clock.ts';

type Clip = { time: number; duration: number; label: string; offset: number };

export function clipsFor(plan: Plan, grouped: boolean, limit: number): Clip[] {
  const inAt = plan.lead,
    mid = inAt + plan.work,
    after = mid + plan.rest;
  const group = grouped;
  const change = group ? 'Rotate' : 'Rest';
  const parts: [number, number, string][] = plan.open
    ? [
        [Math.max(0, inAt - 3), inAt ? 3 : 2, inAt ? 'Ready' : 'Go'],
        [inAt + (inAt ? 0 : 2), 3, 'Count up'],
        [inAt + 30, 2, '30 sec'],
        [inAt + 60, 2, '1 min'],
      ]
    : plan.rounds > 1 && plan.rest >= 5
      ? [
          [mid - 3, 3, 'Work'],
          [mid, 2, change],
          [after - 2, 2, 'Last 2s'],
          [after, 3, 'Go'],
        ]
      : plan.rounds > 1
        ? [
            [mid - 3, 3, 'Work'],
            [mid, Math.min(3, plan.rest || 3), plan.rest ? 'Rest' : 'Next'],
            [limit - 2, 2, 'Last 2s'],
            [limit, 2, 'Finish'],
          ]
        : [
            [Math.max(0, inAt - 3), inAt ? 3 : 2, inAt ? 'Ready' : 'Go'],
            [inAt + (inAt ? 0 : 3), 3, 'Work'],
            [mid - 2, 2, 'Last 2s'],
            [mid, 2, 'Finish'],
          ];

  let offset = 0;
  return parts.map(([time, duration, label]) => {
    const clip = { time, duration, label, offset };
    offset += duration;
    return clip;
  });
}
