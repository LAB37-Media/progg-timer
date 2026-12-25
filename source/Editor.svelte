<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { LEADS, blocksOf, fmt, total } from './clock.ts';
  import { familyOf, formatOf, roundWorkout, makePlan, type Workout } from './workout.ts';
  import type { Runner } from './runner.svelte.ts';

  let { runner: r }: { runner: Runner } = $props();
  let dialog: HTMLDialogElement, scroller: HTMLDivElement, first: HTMLInputElement;
  let mins = $state(''),
    secs = $state(''),
    restMins = $state(''),
    restSecs = $state('');
  let title = $state(''),
    count = $state('1'),
    lead = $state(10);
  let stations = $state<string[]>([]),
    pasteError = $state('');
  const mode = $derived(r.data[0]);
  const grouped = $derived(mode === 'Stations');
  const rounds = $derived(familyOf(r.data) === 'Rounds');
  const every = $derived(formatOf(r.data) === 'Every');
  const split = $derived(formatOf(r.data) === 'Work + rest');
  const max = $derived(Math.floor(60 / Math.max(1, stations.length)));
  const workTitle = $derived(
    every
      ? 'Start every'
      : rounds || grouped
        ? 'Work'
        : mode === 'For time'
          ? 'Time cap · 0:00 for none'
          : 'Duration',
  );
  const result = $derived.by(draft);

  // In an iOS Home Screen app the keyboard shrinks the visual viewport,
  // while a bottom-aligned modal can stay behind it in the layout viewport.
  function fit() {
    const vp = window.visualViewport;
    if (!dialog?.open || !vp) return;
    if (innerHeight - vp.height < 95 || vp.scale > 1.05) {
      delete dialog.dataset.keyboard;
      return;
    }
    dialog.dataset.keyboard = vp.height < 300 ? 'compact' : 'open';
    dialog.style.setProperty('--visible-top', vp.offsetTop + 'px');
    dialog.style.setProperty('--visible-height', vp.height + 'px');
    const focused = document.activeElement;
    if (!focused || !scroller.contains(focused)) return;
    const bounds = scroller.getBoundingClientRect();
    const field = focused.getBoundingClientRect();
    if (field.bottom > bounds.bottom || field.top < bounds.top)
      scroller.scrollTop += field.top - bounds.top - Math.max(0, (bounds.height - field.height) / 2);
  }
  onMount(() => {
    const vp = window.visualViewport;
    vp?.addEventListener('resize', fit);
    vp?.addEventListener('scroll', fit);
    return () => {
      vp?.removeEventListener('resize', fit);
      vp?.removeEventListener('scroll', fit);
    };
  });

  export async function show(focusTime = false) {
    const [m, name, work, rest, n, start, names] = r.data;
    pasteError = '';
    title = name === m ? '' : name;
    [mins, secs] = fmt(work).split(':');
    [restMins, restSecs] = fmt(rest).split(':');
    count = String(n);
    lead = start;
    stations = [...names];
    await tick();
    delete dialog.dataset.keyboard;
    dialog.showModal();
    scroller.scrollTop = dialog.scrollTop = 0;
    if (focusTime) first.focus();
    fit();
  }
  function time(m: string, s: string) {
    if (!/^\d{0,2}$/.test(m) || !/^\d{0,2}$/.test(s) || Number(s) > 59 || !(m || s)) return NaN;
    return Number(m) * 60 + Number(s);
  }
  function pasteTime(e: ClipboardEvent, rest = false) {
    const text = e.clipboardData?.getData('text/plain').trim() || '';
    if (!/^\d{1,2}:[0-5]\d$/.test(text)) return;
    e.preventDefault();
    if (rest) [restMins, restSecs] = text.split(':');
    else [mins, secs] = text.split(':');
  }
  function normalize(rest = false) {
    const t = rest ? time(restMins, restSecs) : time(mins, secs);
    if (!Number.isFinite(t)) return;
    if (rest) [restMins, restSecs] = fmt(t).split(':');
    else [mins, secs] = fmt(t).split(':');
  }
  function draft(): { plan?: Workout; message: string } {
    const found = grouped ? stations.map((s) => s.trim()) : [];
    const amount = rounds || grouped ? Number(count) : 1;
    const work = time(mins, secs);
    const rest = grouped || split ? time(restMins, restSecs) : 0;
    const next: Workout = rounds
      ? roundWorkout(work, rest, amount, lead, title.trim())
      : [mode, title.trim() || mode, work, rest, amount, lead, found];
    if (found.some((x) => !x)) return { message: 'Name each station or remove the empty row.' };
    if (!Number.isInteger(amount) || amount < 1 || amount > max)
      return {
        message: grouped ? 'Choose 1 to ' + max + ' laps.' : 'Enter a whole number from 1 to 60.',
      };
    if (!(mode === 'For time' && work === 0) && (!Number.isInteger(work) || work < 10 || work > 5400))
      return {
        message:
          mode === 'For time'
            ? 'Use 0:00 for no cap or set 0:10 to 90:00.'
            : 'Set the time between 0:10 and 90:00.',
      };
    if (!Number.isInteger(rest) || rest < (grouped ? 5 : 0) || rest > 1800)
      return {
        message: grouped
          ? 'Set the rotation between 0:05 and 30:00.'
          : 'Set the rest between 0:00 and 30:00.',
      };
    const valid = makePlan(next);
    if (!valid) return { message: 'Check the workout name and times.' };
    const note = split && !rest ? ' · Every ' + fmt(work) : valid.rest || split ? ' · No final rest' : '';
    return {
      plan: next,
      message: valid.open ? 'No cap · Tap Finish to stop' : fmt(total(blocksOf(valid))) + ' total' + note,
    };
  }
  function step(delta: number) {
    count = String(Math.max(1, (Number.isInteger(Number(count)) ? Number(count) : 1) + delta));
  }
  function select(e: Event) {
    if (e.target instanceof HTMLInputElement && e.target.inputMode === 'numeric') e.target.select();
    fit();
  }
  async function stationFocus(i: number) {
    if (i >= 6) return;
    if (i === stations.length) stations.push('');
    await tick();
    document.getElementById('station' + 'ABCDEF'[i])?.focus();
  }
  function pasteStations(e: ClipboardEvent, i: number) {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!/[\r\n]/.test(text)) return;
    e.preventDefault();
    const names = text
      .split(/[\r\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!names.length) return;
    if (names.length + i > 6 || names.some((x) => x.length > 22)) {
      pasteError = 'Paste up to ' + (6 - i) + ' stations here, 22 characters each.';
      return;
    }
    pasteError = '';
    stations.splice(i, names.length, ...names);
    void stationFocus(i + names.length - 1);
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!pasteError && result.plan && r.set(result.plan)) dialog.close();
  }
</script>

<dialog id="editor" aria-labelledby="editorName" bind:this={dialog}>
  <form
    id="settings"
    autocomplete="off"
    onsubmit={submit}
    oninput={() => (pasteError = '')}
    onfocusin={select}
  >
    <div class="editTitle">
      <h2 id="editorName">Edit {rounds ? 'rounds' : mode === 'AMRAP' ? mode : mode.toLowerCase()}</h2>
      <button id="cancel" type="button" onclick={() => dialog.close()}>Cancel</button>
    </div>
    <div id="settingsBody" bind:this={scroller}>
      <div class="fields">
        <div id="workLabel" class="timeField" role="group" aria-labelledby="workTitle">
          <span id="workTitle">{workTitle}</span>
          <div class="entry">
            <label>
              <input
                id="mins"
                inputmode="numeric"
                maxlength="2"
                placeholder="0"
                aria-label="Minutes"
                bind:this={first}
                bind:value={mins}
                onclick={select}
                onblur={() => normalize()}
                onpaste={(e) => pasteTime(e)}
              />m
            </label>
            <label>
              <input
                id="secs"
                inputmode="numeric"
                maxlength="2"
                placeholder="00"
                aria-label="Seconds"
                bind:value={secs}
                onclick={select}
                onblur={() => normalize()}
                onpaste={(e) => pasteTime(e)}
              />s
            </label>
          </div>
        </div>
        <div
          id="restLabel"
          class="timeField"
          role="group"
          aria-labelledby="restTitle"
          hidden={!grouped && !split}
        >
          <span id="restTitle">{grouped ? 'Rest & rotate' : 'Rest'}</span>
          <div class="entry">
            <label>
              <input
                id="restMins"
                inputmode="numeric"
                maxlength="2"
                placeholder="0"
                aria-label="Minutes"
                bind:value={restMins}
                onclick={select}
                onblur={() => normalize(true)}
                onpaste={(e) => pasteTime(e, true)}
              />m
            </label>
            <label>
              <input
                id="restSecs"
                inputmode="numeric"
                maxlength="2"
                placeholder="00"
                aria-label="Seconds"
                bind:value={restSecs}
                onclick={select}
                onblur={() => normalize(true)}
                onpaste={(e) => pasteTime(e, true)}
              />s
            </label>
          </div>
        </div>
        <div
          id="lapLabel"
          class="timeField"
          role="group"
          aria-labelledby="lapTitle"
          hidden={!rounds && !grouped}
        >
          <span id="lapTitle">{grouped ? 'Laps' : 'Rounds'}</span>
          <div class="stepper">
            <button
              type="button"
              class="square"
              aria-label="Decrease"
              id="less"
              disabled={Number(count) <= 1}
              onclick={() => step(-1)}
            >
              <svg><use href="#i-remove" /></svg>
            </button>
            <input
              id="rounds"
              inputmode="numeric"
              maxlength="2"
              aria-labelledby="lapTitle"
              bind:value={count}
              onclick={select}
            />
            <button
              type="button"
              class="square"
              aria-label="Increase"
              id="moreRounds"
              disabled={Number(count) >= max}
              onclick={() => step(1)}
            >
              <svg><use href="#i-add" /></svg>
            </button>
          </div>
        </div>
        <label id="countLabel">
          Count-in<select id="lead" bind:value={lead}>
            {#each LEADS as seconds}<option value={seconds}>{seconds ? seconds + 's' : 'Off'}</option>{/each}
          </select>
        </label>
      </div>
      <label>
        Workout name<input
          id="titleInput"
          maxlength="38"
          dir="auto"
          placeholder={rounds ? 'Rounds' : mode}
          bind:value={title}
        />
      </label>
      <div id="stationFields" hidden={!grouped}>
        <div class="stationTitle">
          <span id="stationTitle">Starting stations ({stations.length})</span>
          <button
            type="button"
            id="addStation"
            hidden={stations.length >= 6}
            onclick={() => stationFocus(stations.length)}
          >
            <svg><use href="#i-add" /></svg>Add station
          </button>
        </div>
        <div id="names">
          {#each Array.from('ABCDEF').slice(0, stations.length) as letter, i}
            <div>
              <label for={'station' + letter}>{letter}</label>
              <input
                id={'station' + letter}
                aria-label={'Station ' + letter}
                placeholder={'Station ' + letter}
                dir="auto"
                maxlength="22"
                spellcheck="false"
                enterkeyhint={i === 5 ? 'done' : 'next'}
                bind:value={stations[i]}
                onpaste={(e) => pasteStations(e, i)}
                onkeydown={(e) => {
                  if (e.key === 'Enter' && !e.isComposing && i < 5) {
                    e.preventDefault();
                    void stationFocus(i + 1);
                  }
                }}
              />
              <button
                type="button"
                class="square"
                aria-label={'Remove station ' + letter}
                hidden={stations.length <= 2}
                onclick={() => {
                  stations.splice(i, 1);
                  pasteError = '';
                }}
              >
                <svg><use href="#i-x" /></svg>
              </button>
            </div>
          {/each}
        </div>
      </div>
    </div>
    <footer>
      <p id="estimate" aria-live="polite" class={{ bad: !!pasteError || !result.plan }}>
        {pasteError || result.message}
      </p>
      <button type="submit" class="accent" id="apply" disabled={!!pasteError || !result.plan}>
        Save changes
      </button>
    </footer>
  </form>
</dialog>
