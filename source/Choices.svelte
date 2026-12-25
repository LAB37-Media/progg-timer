<script lang="ts">
  import type { Runner } from './runner.svelte.ts';
  import { defaults, familyOf, formatOf } from './workout.ts';
  import Library from './Library.svelte';

  let { runner: r }: { runner: Runner } = $props();
  const family = $derived(familyOf(r.data));
  const format = $derived(formatOf(r.data));
  const first = {
    Timer: 'Countdown',
    Rounds: 'EMOM',
    Stations: 'Stations',
    Every: 'EMOM',
    'Work + rest': 'Rounds',
    'For time': 'For time',
    Countdown: 'Countdown',
  } as const;
  function choose(key: keyof typeof first) {
    if (key === family || key === format) return;
    r.set(r.drafts.get(key) || defaults(first[key]));
  }
</script>

<nav id="choices" aria-label="Workout setup" hidden={!r.idle}>
  <div class="modeBar">
    <div id="quick" role="group" aria-label="Workout type">
      {#each ['Timer', 'Rounds', 'Stations'] as key}
        <button
          data-mode={key}
          aria-pressed={key === family}
          onclick={() => choose(key as keyof typeof first)}
        >
          {key}
        </button>
      {/each}
    </div>
    {#if !r.room?.viewer}
      <Library runner={r} />
    {/if}
  </div>
  <div id="timerOptions" class="options" role="group" aria-label="Timer format" hidden={family !== 'Timer'}>
    <button data-mode="Countdown" aria-pressed={format === 'Countdown'} onclick={() => choose('Countdown')}>
      Count down <small>AMRAP</small>
    </button>
    <button data-mode="For time" aria-pressed={format === 'For time'} onclick={() => choose('For time')}>
      Count up <small>For time</small>
    </button>
  </div>
  <div id="roundOptions" class="options" role="group" aria-label="Round format" hidden={family !== 'Rounds'}>
    <button data-mode="Every" aria-pressed={format === 'Every'} onclick={() => choose('Every')}>Every</button>
    <button
      data-mode="Work + rest"
      aria-pressed={format === 'Work + rest'}
      onclick={() => choose('Work + rest')}
    >
      Work + rest
    </button>
  </div>
</nav>
