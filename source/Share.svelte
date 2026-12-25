<script lang="ts">
  import { tick } from 'svelte';
  import { drawCard, cardBlob } from './cards.ts';
  import { readPlan, workoutName } from './workout.ts';
  import { classLink, hosted, fileBase, save, saveHTML } from './support.ts';
  import { install, installationHelp, promptInstall, offlineHint } from './install.svelte.ts';
  import type { Runner } from './runner.svelte.ts';

  let { runner: r }: { runner: Runner } = $props();
  let transfer: HTMLDialogElement, installation: HTMLDialogElement, card: HTMLCanvasElement;
  let address: HTMLInputElement, fileInput: HTMLInputElement;
  let message = $state(''),
    manual = $state(''),
    ready = $state(false);
  const legal = document.getElementById('legal') as HTMLDialogElement;
  let native = $state(
    hosted && matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function',
  );
  let ticket = 0;
  export function showInstall() {
    installation.showModal();
  }
  export async function show() {
    if (!r.editable) return;
    message = manual = '';
    ready = false;
    drawCard(card, r.data, r.plan);
    transfer.showModal();
    await Promise.allSettled([document.fonts.ready, document.fonts.load('400 34px Space')]);
    if (transfer.open) {
      drawCard(card, r.data, r.plan);
      ready = true;
    }
  }
  async function share() {
    if (!hosted) return saveHTML(r.data);
    if (native) {
      try {
        await navigator.share({ title: workoutName(r.data) + ' · Progg Timer', url: classLink(r.data) });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        native = false;
        message = 'Sharing is unavailable. Use Copy link instead.';
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(classLink(r.data));
      message = 'Copied a link to this workout.';
    } catch {
      manual = classLink(r.data);
      await tick();
      address.select();
    }
  }
  async function saveCard() {
    const data = r.data;
    try {
      save(await cardBlob(card, data), fileBase(data[1]) + '-workout.png');
      message = 'Keep the original PNG to reopen this workout.';
    } catch {
      message = 'Could not save an image. Use the other sharing option.';
    }
  }
  export async function open(file?: File) {
    if (!file || !r.editable || r.room?.viewer) return;
    const seq = ++ticket,
      version = r.version;
    let proposed;
    try {
      if (file.size < 4 * 1024 * 1024) proposed = readPlan(await file.arrayBuffer());
    } catch {
      /* not a workout */
    }
    if (seq !== ticket || version !== r.version || !r.editable) return;
    if (proposed && r.set(proposed)) {
      for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close();
      r.message = 'Workout loaded.';
    } else {
      message = r.message = 'Use an original workout PNG under 4 MB.';
    }
  }
</script>

<dialog id="transfer" bind:this={transfer} aria-labelledby="shareTitle">
  <div class="editTitle">
    <h2 id="shareTitle">Share workout</h2>
    <button id="closeCard" onclick={() => transfer.close()} class="square" aria-label="Close">
      <svg><use href="#i-x" /></svg>
    </button>
  </div>
  <canvas id="card" bind:this={card} width="1080" height="1350" aria-label="Workout and station summary"
  ></canvas>
  <div id="send">
    <button id="saveCard" disabled={!ready} onclick={saveCard} class="accent">
      <svg><use href="#i-image" /></svg>Save PNG
    </button><button
      id="share"
      type="button"
      onclick={share}
      title={native ? 'Share this workout' : hosted ? 'Copy a ready workout link' : 'Save a ready copy'}
    >
      <svg><use href={native ? '#i-send' : hosted ? '#i-share' : '#i-save'} /></svg><span>
        {native ? 'Share link' : hosted ? 'Copy link' : 'Save timer'}
      </span>
    </button>
  </div>
  <div id="cardStatus" role="status">
    {message || (hosted ? offlineHint() : 'Open the PNG here to edit the workout.')}
  </div>
  <div id="manual" hidden={!manual}>
    <label>Workout link<input id="address" bind:this={address} value={manual} readonly /></label>
  </div>
  <button id="openCard" onclick={() => fileInput.click()}>
    <svg><use href="#i-open" /></svg>Open workout card
  </button>
  <div class="credits">
    <span>
      <a href="https://github.com/delarc0" target="_blank" rel="noopener noreferrer">Erik</a>
      at <a href="https://lab37.io/" target="_blank" rel="noopener noreferrer">LAB37</a>
    </span>
    <button id="license" onclick={() => legal.showModal()} aria-haspopup="dialog" aria-controls="legal">
      GPLv3
    </button>
    <a href="https://github.com/LAB37-Media/progg-timer" target="_blank" rel="noopener noreferrer">
      Star on GitHub
    </a>
  </div>
</dialog>
<dialog id="installation" bind:this={installation} class="sheet" aria-labelledby="installTitle">
  <div class="editTitle">
    <h2 id="installTitle">Install Progg Timer</h2>
    <button id="closeInstall" onclick={() => installation.close()} class="square" aria-label="Close">
      <svg><use href="#i-x" /></svg>
    </button>
  </div>
  <p id="howToInstall">
    {install.offer ? 'Open the timer in its own window, straight from your device.' : installationHelp()}
  </p>
  <button id="installNow" class="accent" hidden={!install.offer} onclick={promptInstall}>Install app</button>
  <p id="offlineStatus" role="status" data-ready={install.ready}>
    {install.ready === undefined
      ? 'Preparing offline access…'
      : install.ready
        ? 'Offline ready'
        : offlineHint()}
  </p>
  <p>Open the app once online after adding it. Save a workout as a PNG to take it with you.</p>
</dialog>

<input
  type="file"
  id="cardFile"
  accept="image/png"
  hidden
  bind:this={fileInput}
  onchange={() => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    void open(file);
  }}
/>
