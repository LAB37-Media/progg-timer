<script lang="ts">
  import { tick } from 'svelte';
  import { sameSetup } from './library.ts';
  import { setupSummary, workouts, type Workout } from './workout.ts';
  import type { Runner } from './runner.svelte.ts';

  let { runner: r }: { runner: Runner } = $props();
  let dialog: HTMLDialogElement;
  let shelf = $state.raw<ReturnType<typeof workouts.read>>();
  let feedback = $state('');
  let removed = $state.raw<Workout>();
  const current = $derived(shelf?.saved.some((x) => sameSetup(x, r.data)));
  const saved = $derived(shelf?.saved.filter((x) => !sameSetup(x, r.data)) ?? []);
  const recent = $derived(
    shelf?.recent.filter((x) => !sameSetup(x, r.data) && !saved.some((p) => sameSetup(x, p))) ?? [],
  );
  const locked = $derived(!!r.room && (!r.room.online || r.room.pending));

  async function show() {
    if (r.phase !== 'idle' || r.room?.viewer) return;
    feedback = '';
    removed = undefined;
    shelf = workouts.read();
    await tick();
    if (r.phase !== 'idle') return;
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function change(data: Workout, keep: boolean) {
    shelf = workouts.setSaved(data, keep);
    removed = keep ? undefined : data;
    feedback =
      keep && !shelf.saved.some((x) => sameSetup(x, data))
        ? 'Library full. Remove a favourite to make room.'
        : keep
          ? 'Added to favourites.'
          : 'Removed from favourites.';
  }
  function load(data: Workout) {
    if (r.phase !== 'idle' || locked || !r.set(data)) {
      feedback = 'The timer changed. Close the library and check the clock.';
      return;
    }
    dialog.close();
  }
</script>

<svelte:window
  onstorage={() => {
    if (dialog.open) shelf = workouts.read();
  }}
/>

<button
  id="libraryButton"
  aria-haspopup="dialog"
  aria-controls="library"
  title="Favourites and recent workouts"
  aria-label="Workout library"
  disabled={r.phase !== 'idle' || locked}
  onclick={show}
>
  <svg aria-hidden="true"><use href="#i-bookmark" /></svg><span>Library</span>
</button>

{#snippet description(info: ReturnType<typeof setupSummary>)}
  <span class="workoutText">
    <strong dir="auto">{info.heading}</strong>
    <span>{info.timing} <span class="countIn">· {info.start}</span></span>
    {#if info.stations.length}<span dir="auto">{info.stations.join(' · ')}</span>{/if}
  </span>
{/snippet}

<dialog
  id="library"
  aria-labelledby="libraryTitle"
  bind:this={dialog}
  onclose={() => {
    if (!dialog.open) shelf = undefined;
  }}
>
  <div class="editTitle">
    <h2 id="libraryTitle">Workout library</h2>
    <button class="square" aria-label="Close library" onclick={() => dialog.close()}>
      <svg><use href="#i-x" /></svg>
    </button>
  </div>
  {#if shelf}
    <div class="shelf">
      <div class="now">
        {@render description(setupSummary(r.data))}
        <button
          id="saveWorkout"
          class={{ accent: !current }}
          aria-pressed={!!current}
          aria-label={current
            ? 'Remove current workout from favourites'
            : 'Save current workout to favourites'}
          onclick={() => change(r.data, !current)}
        >
          <svg aria-hidden="true"><use href="#i-bookmark" /></svg>
          {current ? 'Saved' : 'Save'}
        </button>
      </div>
      {#each [{ list: saved, isRecent: false }, { list: recent, isRecent: true }] as { list, isRecent }}
        {#if list.length}
          <div class="shelfTitle">
            <h3>{isRecent ? 'Recent' : 'Favourites'}</h3>
          </div>
          {#each list as data (JSON.stringify(data))}
            <div class="workoutRow">
              <button class="loadWorkout" disabled={locked} onclick={() => load(data)}>
                {@render description(setupSummary(data))}
              </button>
              <button
                class="markWorkout"
                aria-label={(isRecent ? 'Save to favourites · ' : 'Remove from favourites · ') +
                  setupSummary(data).heading +
                  ' · ' +
                  setupSummary(data).timing}
                aria-pressed={!isRecent}
                onclick={() => change(data, isRecent)}
              >
                <svg><use href="#i-bookmark" /></svg>
              </button>
            </div>
          {/each}
        {/if}
      {/each}
      {#if !saved.length && !shelf.recent.length && !current}
        <p class="shelfHint">Save this setup or start a workout to find it here later.</p>
      {/if}
    </div>
    <div class="libraryNote">
      <span role="status">
        {workouts.temporary
          ? 'Storage unavailable. Changes last only in this tab.'
          : feedback || 'On this device only'}
      </span>
      {#if removed}
        <button onclick={() => removed && change(removed, true)}>Undo</button>
      {:else if shelf.recent.length}
        <button
          id="clearRecent"
          aria-label="Clear recent workouts"
          onclick={() => {
            shelf = workouts.clearRecent();
            feedback = 'Recent workouts cleared.';
          }}
        >
          Clear recent
        </button>
      {/if}
    </div>
  {/if}
</dialog>
