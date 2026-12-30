<script lang="ts">
  import { onMount } from 'svelte';
  import { formatTime } from '@/core/loop/loop';
  import type { Message, PlayerState, Reply } from '@/core/messaging/messages';

  let player = $state<PlayerState | null>(null);
  let error = $state('');

  async function send(msg: Message) {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return;
    try {
      const reply = (await browser.tabs.sendMessage(tab.id, msg)) as Reply;
      if (reply.ok) {
        player = reply.state;
        error = '';
      } else error = reply.error;
    } catch {
      player = null;
      error = 'Open a YouTube video and reload the page.';
    }
  }

  onMount(() => {
    void send({ type: 'get-state' });
    // Keep the playhead position fresh while the popup is open.
    const timer = setInterval(() => void send({ type: 'get-state' }), 500);
    return () => clearInterval(timer);
  });

  const practice = $derived(player?.practice ?? null);
  const abLabel = $derived(
    !practice
      ? 'Set A'
      : practice.loop
        ? 'Clear loop'
        : practice.pendingStart !== null
          ? 'Set B'
          : 'Set A',
  );
</script>

<main>
  <h1>Resonate</h1>
  {#if error}
    <p class="note">{error}</p>
  {:else if player && !player.available}
    <p class="note">No audio or video found on this page.</p>
  {:else if player}
    <label>
      Speed <strong>{Math.round(player.speed * 100)}%</strong>
      <input
        type="range"
        min="0.25"
        max="2"
        step="0.05"
        value={player.speed}
        oninput={(e) => send({ type: 'set-speed', speed: +e.currentTarget.value })}
      />
    </label>
    <label>
      Pitch <strong>{player.semitones > 0 ? '+' : ''}{player.semitones} st</strong>
      <input
        type="range"
        min="-12"
        max="12"
        step="1"
        value={player.semitones}
        disabled={!!player.pitchBlockedReason}
        oninput={(e) => send({ type: 'set-pitch', semitones: +e.currentTarget.value })}
      />
    </label>
    {#if player.pitchBlockedReason === 'drm'}
      <p class="note">Pitch is unavailable for protected media.</p>
    {:else if player.pitchBlockedReason}
      <p class="note">Pitch could not start on this page.</p>
    {/if}

    <label class="check">
      <input
        type="checkbox"
        checked={player.timelineVisible}
        onchange={() => send({ type: 'timeline-toggle' })}
      />
      Show waveform timeline on the video
    </label>

    {#if practice}
      <section>
        <h2>Loop</h2>
        <p class="note">
          {#if practice.loop}
            {formatTime(practice.loop.start)} to {formatTime(practice.loop.end)}
            {practice.loopEnabled ? '(on)' : '(off)'}
          {:else if practice.pendingStart !== null}
            A at {formatTime(practice.pendingStart)}. Play to where it should end, then press Set B.
          {:else}
            Play to where the loop should start, then press Set A.
          {/if}
        </p>
        <div class="row">
          <button onclick={() => send({ type: 'loop-ab' })}>{abLabel}</button>
          {#if practice.loop}
            <button onclick={() => send({ type: 'loop-toggle' })}>
              {practice.loopEnabled ? 'Pause loop' : 'Resume loop'}
            </button>
          {/if}
        </div>
      </section>

      <section>
        <h2>Markers</h2>
        <div class="row">
          <button onclick={() => send({ type: 'go-previous' })} aria-label="Previous marker">
            ⏮
          </button>
          <button onclick={() => send({ type: 'marker-add' })}>
            Add at {formatTime(practice.time)}
          </button>
          <button onclick={() => send({ type: 'go-next' })} aria-label="Next marker">⏭</button>
        </div>
        {#if practice.markers.length === 0}
          <p class="note">No markers yet. Add one at each verse, chorus or tricky bit.</p>
        {:else}
          <ul>
            {#each practice.markers as marker, i (marker.id)}
              <li>
                <button class="time" onclick={() => send({ type: 'marker-go', id: marker.id })}>
                  {formatTime(marker.time)}
                </button>
                <input
                  class="name"
                  type="text"
                  value={marker.label}
                  placeholder={`Marker ${i + 1}`}
                  aria-label={`Name of marker ${i + 1}`}
                  maxlength="80"
                  onchange={(e) =>
                    send({ type: 'marker-rename', id: marker.id, label: e.currentTarget.value })}
                />
                <button
                  onclick={() => send({ type: 'marker-loop', id: marker.id })}
                  title="Loop from here to the next marker"
                  aria-label={`Loop section from marker ${i + 1}`}
                >
                  🔁
                </button>
                <button
                  onclick={() => send({ type: 'marker-remove', id: marker.id })}
                  aria-label={`Delete marker ${i + 1}`}
                >
                  ✕
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}
  {/if}
</main>

<style>
  main {
    width: 320px;
    padding: 12px 16px;
    font:
      14px system-ui,
      sans-serif;
  }
  h1 {
    font-size: 16px;
    margin: 0 0 8px;
  }
  h2 {
    font-size: 13px;
    margin: 0 0 4px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  section {
    margin-top: 14px;
    padding-top: 10px;
    border-top: 1px solid #8884;
  }
  label {
    display: block;
    margin: 12px 0;
  }
  .check {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  input[type='range'] {
    width: 100%;
  }
  .row {
    display: flex;
    gap: 6px;
  }
  .row button:nth-child(2) {
    flex: 1;
  }
  ul {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    max-height: 180px;
    overflow-y: auto;
  }
  li {
    display: flex;
    gap: 4px;
    align-items: center;
    margin-bottom: 4px;
  }
  .time {
    font-variant-numeric: tabular-nums;
    min-width: 62px;
  }
  .name {
    flex: 1;
    min-width: 0;
  }
  .note {
    color: #888;
    margin: 4px 0 8px;
  }
</style>
