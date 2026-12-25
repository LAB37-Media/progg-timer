<script lang="ts">
  import { onMount } from 'svelte';
  import { Runner } from './runner.svelte.ts';
  import { workoutName } from './workout.ts';
  import { viewFor, buttonsFor } from './view.ts';
  import { sceneAt } from './events.ts';
  import { install } from './install.svelte.ts';
  import Choices from './Choices.svelte';
  import Board from './Board.svelte';
  import Editor from './Editor.svelte';
  import Share from './Share.svelte';
  import Preview from './Preview.svelte';
  import RoomInfo from './RoomInfo.svelte';

  const r = new Runner();
  const view = $derived(viewFor(r));
  const controls = $derived(buttonsFor(r));
  const preview = $derived(r.phase === 'preview');
  const scene = $derived(preview ? sceneAt(r.cues, Math.floor(r.position * 1000 + 0.001)) : 'base');
  const signal = $derived(scene === 'lime' ? 'work' : scene === 'coral' ? 'rotate' : 'base');
  const multi = $derived(r.data[6].length);
  const canShare = $derived(r.editable && r.phase !== 'invalid');
  const locked = $derived(!!r.room && (!r.room.online || r.room.pending));
  let editor: Editor, share: Share;
  let pressed: string | undefined;
  let drop = $state(false);
  let dark = $state(initialTheme() === 'dark');
  const themeLabel = $derived(dark ? 'Use light controls' : 'Use dark controls');

  function initialTheme() {
    try {
      const choice = localStorage.getItem('progg.timer.theme');
      if (choice === 'dark' || choice === 'light') return choice;
    } catch {}
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  $effect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]')!.setAttribute('content', dark ? '#080907' : '#f4f3ec');
  });
  function theme() {
    dark = !dark;
    try {
      localStorage.setItem('progg.timer.theme', dark ? 'dark' : 'light');
    } catch {}
  }
  function wall() {
    document.body.classList.add('wall');
    if (document.fullscreenEnabled) void document.documentElement.requestFullscreen().catch(() => {});
  }
  function exitWall() {
    if (!r.room?.viewer) document.body.classList.remove('wall');
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }
  function boardClick(event: MouseEvent) {
    if (!(event.target instanceof Element) || !event.target.closest('#board')) return;
    if (r.room?.viewer && !document.fullscreenElement) wall();
    else if (document.body.classList.contains('wall')) exitWall();
  }
  function key(e: KeyboardEvent) {
    if (document.querySelector('dialog[open]') || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      if (document.body.classList.contains('wall')) exitWall();
      else if (preview) r.secondary();
    }
    if (e.code === 'Space' && (document.body.classList.contains('wall') || e.target === document.body)) {
      e.preventDefault();
      if (!locked) r.primary();
    }
  }
  function drag(e: DragEvent) {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    drop = (e.type === 'dragenter' || e.type === 'dragover') && r.editable && !r.room?.viewer;
    if (e.type === 'drop') void share.open(e.dataTransfer.files[0]);
  }
  onMount(() => {
    if (r.room?.viewer) document.body.classList.add('wall');
    const changed = () => {
      if (!document.fullscreenElement) exitWall();
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  });
</script>

<svelte:head><title>{workoutName(r.data)} · Progg Timer</title></svelte:head>
<svelte:window
  onhashchange={() => r.loadLink()}
  onkeydown={key}
  onclick={boardClick}
  ondragenter={drag}
  ondragleave={drag}
  ondragover={drag}
  ondrop={drag}
  onpageshow={() => r.visibility()}
/>
<svelte:document onvisibilitychange={() => r.visibility()} />
<main
  id="timer"
  class={{
    solo: !multi,
    large: multi > 4,
    moving: !!multi && view.rest,
    simple: r.data[1] === r.data[0] && (r.data[0] === 'Countdown' || r.plan.up),
  }}
  data-kind={view.kind}
  data-state={r.phase}
  data-scene={signal}
  data-drop={drop}
>
  <header>
    <h1 aria-label="Progg Timer">
      <span class="progg">PROGG<i aria-hidden="true"></i></span><span class="product">Timer</span>
    </h1>
    <div class="tools">
      {#if r.room}<RoomInfo room={r.room} />{/if}
      <button
        id="install"
        hidden={!canShare || !install.visible}
        aria-label="Install Progg Timer"
        aria-haspopup="dialog"
        aria-controls="installation"
        onclick={() => share.showInstall()}
      >
        <svg><use href="#i-install" /></svg><span>Install</span>
      </button>
      <button
        id="exchange"
        hidden={!canShare}
        aria-label="Share or open workout"
        title="Share or open workout"
        onclick={() => share.show()}
      >
        <svg><use href="#i-send" /></svg><span>Share</span>
      </button>
      <button
        id="sound"
        hidden={preview || r.silent}
        class="square"
        title={r.sound.title}
        aria-label={r.sound.title}
        aria-pressed={r.sound.on}
        onclick={() => r.sound.toggle()}
      >
        <svg><use href={r.sound.on ? '#i-sound' : '#i-muted'} /></svg>
      </button>
      <button id="theme" class="square" title={themeLabel} aria-label={themeLabel} onclick={theme}>
        <svg><use href="#i-theme" /></svg>
      </button>
      <button
        id="wall"
        hidden={preview || r.phase === 'invalid'}
        class="square"
        title="Full screen"
        aria-label="Full screen"
        onclick={wall}
      >
        <svg><use href="#i-expand" /></svg>
      </button>
    </div>
  </header>
  <Choices runner={r} />
  <Board runner={r} {view} edit={() => editor.show(true)} />
  {#if preview}
    <Preview runner={r} {view} />
  {/if}
  <section id="bottom">
    <div id="meta" hidden={!r.editable}>
      <button
        id="edit"
        title="Edit the workout"
        aria-label="Edit workout"
        aria-haspopup="dialog"
        aria-controls="editor"
        onclick={() => editor.show()}
      >
        <svg><use href="#i-edit" /></svg><span>Edit</span>
      </button>
      <div id="summary">{view.summary}</div>
    </div>
    <div id="controls">
      <button id="third" hidden={!controls.end} disabled={locked} onclick={() => r.confirm()}>
        <svg><use href="#i-end" /></svg><span>End</span>
      </button>
      <button
        id="second"
        hidden={!controls.secondary}
        disabled={locked && !preview}
        onpointerdown={() => (pressed = r.blockId)}
        onclick={(e) => {
          r.secondary(e.detail ? pressed : undefined);
          pressed = undefined;
        }}
      >
        <svg><use href={'#i-' + (controls.secondary?.[1] || 'next')} /></svg><span>
          {controls.secondary?.[0] || ''}
        </span>
      </button>
      <button
        id="primary"
        class={['accent', { danger: r.phase === 'confirm' }]}
        disabled={locked && !preview}
        onclick={() => r.primary()}
      >
        <svg><use href={'#i-' + controls.primary[1]} /></svg><span>{controls.primary[0]}</span>
      </button>
    </div>
    <div id="info" role="status">
      {r.room?.error ||
        r.message ||
        r.room?.warning ||
        (r.sound.blocked && !r.silent ? 'Tap the speaker to retry sound.' : controls.help || '')}
    </div>
  </section>
</main>
{#if r.room && !r.room.online}
  <div id="reconnecting" role="status">Reconnecting to the room</div>
{/if}
<Editor runner={r} bind:this={editor} />
<Share runner={r} bind:this={share} />
