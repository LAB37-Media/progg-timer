<script lang="ts">
  import { onMount } from 'svelte';
  import type { Runner } from './runner.svelte.ts';
  import { familyOf, formatOf, workoutName, roundWorkout, roundMode, type Workout } from './workout.ts';
  import { glyphs, clockWidth, labelWidth } from './numerals.ts';
  import { stationsAt } from './events.ts';
  import { fmt } from './clock.ts';
  import type { viewFor } from './view.ts';

  let {
    runner: r,
    view: v,
    edit,
  }: { runner: Runner; view: ReturnType<typeof viewFor>; edit: () => void } = $props();
  const family = $derived(familyOf(r.data));
  const format = $derived(formatOf(r.data));
  const rounds = $derived(r.idle && family === 'Rounds');
  const stations = $derived(stationsAt(r.data[6], v.assigned));
  const caps = [0, 300, 600, 900];
  const durations = [60, 180, 300, 600, 900];
  const intervals = [60, 90, 120, 180];
  const splits = [30, 40, 45];
  const tabata = $derived(roundMode(r.plan.work, r.plan.rest, r.plan.rounds) === 'Tabata');
  const splitPreset = $derived(splits.includes(r.plan.work) && r.plan.work + r.plan.rest === 60);
  let width = $state(0),
    height = $state(0),
    fontsReady = $state(false);
  let center = $derived(!r.data[6].length || width < height * 1.18);

  onMount(() => {
    void document.fonts.ready.then(() => (fontsReady = true));
  });

  function duration(time: number) {
    const next: Workout = [...r.data];
    next[2] = time;
    r.set(next);
  }
  function setRounds(work = r.data[2], rest = r.data[3], count = r.data[4]) {
    const name = r.data[1] === r.data[0] ? '' : r.data[1];
    r.set(roundWorkout(work, rest, count, r.plan.lead, name));
  }
</script>

<div id="frame">
  <section id="board" aria-label="Class display" bind:clientWidth={width} bind:clientHeight={height}>
    <div class="topline">
      <div id="title">
        <span class="progg">PROGG<i aria-hidden="true"></i></span>
        <h2 id="name">{workoutName(r.data)}</h2>
      </div>
      <div class="detail">
        <button
          id="fewer"
          class="square"
          aria-label="Remove one round"
          hidden={!rounds}
          disabled={r.data[4] <= 1}
          onclick={() => setRounds(undefined, undefined, r.data[4] - 1)}
        >
          <svg><use href="#i-remove" /></svg>
        </button>
        <div id="detail">{v.timing}</div>
        <button
          id="extra"
          class="square"
          aria-label="Add one round"
          hidden={!rounds}
          disabled={r.data[4] >= 60}
          onclick={() => setRounds(undefined, undefined, r.data[4] + 1)}
        >
          <svg><use href="#i-add" /></svg>
        </button>
      </div>
    </div>
    <div class="body">
      <div class="clock">
        <div class="status">
          <span id="phase" role="status" class={{ long: v.label.length > 9 }}>{v.label}</span>
        </div>
        <div class="time">
          <span id="seconds" role="timer" class="sr">{v.seconds}</span>
          <svg
            id="ink"
            aria-hidden="true"
            viewBox={'-2 -2 ' + (clockWidth(v.seconds) + 4) + ' 164'}
            preserveAspectRatio={center ? 'xMidYMid meet' : 'xMinYMid meet'}
          >
            {#each glyphs(v.seconds) as glyph}
              <path d={glyph.d} transform={'translate(' + glyph.x + ' 0)'} />
            {/each}
          </svg>
          <button
            id="editTime"
            type="button"
            aria-label="Edit time"
            aria-haspopup="dialog"
            aria-controls="editor"
            title="Edit time"
            disabled={!r.idle || r.room?.viewer}
            onclick={edit}
          ></button>
        </div>
        <div id="context" hidden={r.idle && (family === 'Timer' || format === 'Every')}>{v.context}</div>
        <div
          id="durations"
          class="presets"
          hidden={!r.idle || family !== 'Timer' || r.plan.up}
          aria-label="Duration in minutes"
          role="group"
        >
          {#each durations as seconds}
            <button value={seconds} aria-pressed={r.plan.work === seconds} onclick={() => duration(seconds)}>
              {seconds / 60}m
            </button>
          {/each}
          <button
            class="custom"
            aria-haspopup="dialog"
            aria-controls="editor"
            aria-pressed={!durations.includes(r.plan.work)}
            onclick={edit}
          >
            Custom
          </button>
        </div>
        <div id="caps" class="presets" hidden={!r.idle || !r.plan.up} aria-label="Time cap" role="group">
          {#each caps as cap}
            <button value={cap} aria-pressed={r.plan.work === cap} onclick={() => duration(cap)}>
              {cap ? cap / 60 + 'm' : 'No cap'}
            </button>
          {/each}
          <button
            class="custom"
            aria-haspopup="dialog"
            aria-controls="editor"
            aria-pressed={!caps.includes(r.plan.work)}
            onclick={edit}
          >
            Custom
          </button>
        </div>
        <div
          id="intervals"
          class="presets"
          hidden={!r.idle || format !== 'Every'}
          aria-label="Start a round every"
          role="group"
        >
          {#each intervals as time}
            <button
              value={time}
              aria-pressed={r.plan.work === time}
              aria-label={time === 60 ? '1:00 EMOM' : undefined}
              onclick={() => setRounds(time, 0)}
            >
              {fmt(time)}{#if time === 60}<small>EMOM</small>{/if}
            </button>
          {/each}
          <button
            class="custom"
            aria-haspopup="dialog"
            aria-controls="editor"
            aria-pressed={!intervals.includes(r.plan.work)}
            onclick={edit}
          >
            Custom
          </button>
        </div>
        <div
          id="splits"
          class="presets"
          hidden={!r.idle || format !== 'Work + rest'}
          aria-label="Work and rest presets"
          role="group"
        >
          {#each splits as seconds}
            <button
              value={seconds}
              aria-label={seconds + 's work, ' + (60 - seconds) + 's rest'}
              aria-pressed={splitPreset && r.plan.work === seconds}
              onclick={() => setRounds(seconds, 60 - seconds)}
            >
              {seconds}/{60 - seconds}
            </button>
          {/each}
          <button id="tabata" aria-pressed={tabata} onclick={() => setRounds(20, 10, 8)}>
            Tabata <small>8 × 20/10</small>
          </button>
          <button
            class="custom"
            aria-haspopup="dialog"
            aria-controls="editor"
            aria-pressed={!tabata && !splitPreset}
            onclick={edit}
          >
            Custom
          </button>
        </div>
      </div>
      <div class="groups">
        <div class="labels"><b>Group</b><b id="task">{v.task}</b></div>
        <div id="stations" class={{ moved: v.rest && !r.paused }} style:--count={stations.length}>
          {#each stations as item}
            <div class="row">
              <i>{item.group}</i><strong
                dir="auto"
                style:--chars={fontsReady ? labelWidth(item.station) : 10}
              >
                {item.station}
              </strong>
            </div>
          {/each}
        </div>
      </div>
    </div>
    <div id="rail" aria-hidden="true" hidden={r.idle || v.countdown || r.plan.open}>
      {#each Array(r.plan.rounds) as _, i}
        <span
          class={{
            past: v.end || i < v.round || (v.rest && i === v.round),
            current: !v.end && !v.rest && i === v.round,
          }}
        >
          <i style:transform={'scaleX(' + (i === v.round ? r.progress : 0) + ')'}></i>
        </span>
      {/each}
    </div>
  </section>
</div>
