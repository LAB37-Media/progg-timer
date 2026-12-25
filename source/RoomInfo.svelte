<script lang="ts">
  import type { Runner } from './runner.svelte.ts';
  let { room }: { room: NonNullable<Runner['room']> } = $props();
  let dialog: HTMLDialogElement;
</script>

<button id="room" aria-haspopup="dialog" aria-controls="roomDetails" onclick={() => dialog.showModal()}>
  <i class={{ connected: room.online }}></i>Room
</button>
<dialog id="roomDetails" bind:this={dialog} class="sheet" aria-labelledby="roomTitle">
  <div class="editTitle">
    <h2 id="roomTitle">Gym controller</h2>
    <button class="square" aria-label="Close" onclick={() => dialog.close()}>
      <svg><use href="#i-x" /></svg>
    </button>
  </div>
  <p>{room.online ? 'Connected · ' + room.latency + ' ms round trip' : 'Reconnecting'}</p>
  {#if room.warning}<strong role="status">{room.warning}</strong>{/if}
  {#if room.displayURL}
    <div>
      Open this address on the TV<br />
      <a href={room.displayURL} target="_blank" rel="noopener noreferrer">{room.displayURL}</a>
    </div>
  {/if}
  <p>The wall display is silent. The controller keeps time if this screen disconnects.</p>
  <div>
    WLED · {room.wled ? 'Presets enabled' : 'Off'}<br />
    Sonos · {room.sonos ? 'Announcements enabled' : 'Off'}
  </div>
  <p>Preview never triggers hardware.</p>
</dialog>
