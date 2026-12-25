<script lang="ts">
  import { tick } from 'svelte';
  import { stationsAt } from './events.ts';
  import { fmt } from './clock.ts';
  import { save } from './support.ts';
  import { labelWidth } from './numerals.ts';
  import type { Runner } from './runner.svelte.ts';
  import type { viewFor } from './view.ts';

  let { runner: r, view: v }: { runner: Runner; view: ReturnType<typeof viewFor> } = $props();
  let dialog: HTMLDialogElement, events: HTMLDivElement;
  let active = $state(0);
  const rotate = $derived(v.rest || v.round > 0);
  const from = $derived(v.rest ? v.round : Math.max(v.round - 1, 0));
  const sources = $derived(stationsAt(r.data[6], from));
  const targets = $derived(stationsAt(r.data[6], from + 1));
  const condensed = $derived(r.data[6].some((s) => labelWidth(s) > 11));
  const labels = {
    count_in: 'Count-in',
    work: 'Work',
    rest: 'Rest',
    rotate: 'Rotate',
    tick: 'Tick',
    finish: 'Finish',
  };

  async function inspect() {
    r.seek(r.previewPos, false);
    active = Math.max(
      0,
      r.cues.findLastIndex((c) => c.atMs <= Math.round(r.position * 1000)),
    );
    await tick();
    dialog.showModal();
    events.children[active]?.scrollIntoView({ block: 'center' });
  }
  function exportCues() {
    const text = JSON.stringify(
      { version: 1, durationMs: r.plan.open ? null : r.limit * 1000, cues: r.cues },
      null,
      2,
    );
    save(new Blob([text], { type: 'application/json' }), 'progg-timer-cues.json');
  }
</script>

<div id="echo" aria-hidden="true">
  <div class="echoTime"><b id="echoLabel">{v.label}</b><span id="echoClock">{v.seconds}</span></div>
  <div id="echoRows" class={{ condensed }}>
    {#each sources.map( (item, i) => ({ ...item, dest: condensed && !rotate ? item.station : targets[i].station }) ) as item}
      <div data-at={rotate ? 'new' : 'old'}>
        <i>{item.group}</i><span>{item.station}</span>
        <strong>
          <svg><use href="#i-arrow" /></svg><b style:--length={labelWidth(item.dest)}>{item.dest}</b>
        </strong>
      </div>
    {/each}
  </div>
</div>
<section id="rehearsal" aria-label="Room simulation">
  <div class="rehearsal-bar">
    <span id="dry">Room preview</span>
    <span id="eventName">{fmt(Math.floor(r.position + 1e-6))} / {r.plan.open ? 'No cap' : fmt(r.limit)}</span>
    <button id="inspect" type="button" onclick={inspect}>
      <svg><use href="#i-code" /></svg>Inspect cues
    </button>
  </div>
  <div id="scrub" role="group" aria-label="Preview cue">
    {#each r.clips as clip, i}
      <button type="button" aria-pressed={i === r.clip} onclick={() => r.seek(clip.offset, false)}>
        <small>{fmt(clip.time)}</small><b>{clip.label}</b>
      </button>
    {/each}
  </div>
</section>
<dialog id="inspector" aria-labelledby="inspectorTitle" bind:this={dialog}>
  <div class="editTitle">
    <h2 id="inspectorTitle">Cue inspector</h2>
    <button id="closeInspector" class="square" aria-label="Close" onclick={() => dialog.close()}>
      <svg><use href="#i-x" /></svg>
    </button>
  </div>
  <div class="subline"><span>Simulation only</span><span>Time from start</span></div>
  <div id="events" bind:this={events}>
    {#each r.cues as cue, i}
      <button type="button" aria-pressed={i === active} onclick={() => (active = i)}>
        <span>{fmt(cue.atMs / 1000)}</span>
        <b>{labels[cue.event]}{cue.remaining ? ' ' + cue.remaining : ''}</b>
        <small>{cue.light ? cue.light.scene + ' · ' + cue.light.holdMs / 1000 + 's' : ''}</small>
      </button>
    {/each}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard users can scroll the cue JSON) -->
  <pre id="payload" tabindex="0" role="region" aria-label="Selected cue JSON">{JSON.stringify(
      r.cues[active],
      null,
      2,
    )}</pre>
  <div class="cueFiles">
    <a
      href="https://github.com/LAB37-Media/progg-timer/blob/main/source/events.ts"
      target="_blank"
      rel="noopener noreferrer"
    >
      Source on GitHub
    </a>
    <button id="saveEvents" class="accent" onclick={exportCues}>
      <svg><use href="#i-save" /></svg>Save JSON
    </button>
  </div>
</dialog>
