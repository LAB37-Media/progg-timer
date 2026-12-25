# Run a gym on the local network

Use [the public timer](https://timer.progg.app/) for one screen. For a coach and a TV that stay together, run the optional **progg-gym** controller on one computer. It owns the workout, serves both pages and can send cues to WLED and Sonos. The public website has no connection to your room.

## Try it on one computer

Install [Rust with rustup](https://rustup.rs/) and [Node.js](https://nodejs.org/) 24 or newer. From the repository root, run

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run gym
```

Open [the controls](http://127.0.0.1:3737/) and [the wall display](http://127.0.0.1:3737/display) in separate windows. Choose **Start** on the controls and **Skip count-in**. Pause and choose **Skip block**. Both windows should now read **0:20** and send group A to Row. Resume or choose **End → End class**.

The default listens on loopback. WLED and Sonos are off. **Preview** always stays on the coach screen. If you have enabled hardware outputs, **Start** drives them.

The compiled binary includes the app and three short tones. To run it without the build tools, run `npm run build` then `cargo build --locked --release -p progg-gym` on a build machine for the target system. Copy the executable from `target/release/`. Rebuild it after changing the web app. Each controller process owns one room.

## Add a tablet and TV

Make a local `gym.local.json` and substitute the addresses for your own equipment. This example gives the computer and one coach tablet permission to change the timer.

```json
{
  "listen": "192.168.1.20:3737",
  "coaches": ["192.168.1.21"]
}
```

```sh
npm run gym -- --config gym.local.json
```

Open the printed **Coach** address on the tablet. Tap **Room** to find the TV address ending in `/display`. Other clients receive a silent read-only view. A tap on the TV requests fullscreen where supported. The coach can load the same PNG cards as the public timer.

- Use a trusted, isolated LAN. The server uses plain HTTP and allows control by client IP. Reserve these addresses. Anyone who can assume an allowed address can control the workout. Keep the port off the internet. A shared reverse proxy can make unrelated clients look like one coach.
- Use the exact private IPv4 address, not a wildcard. The server validates the host and the browser origin. No login, cloud account, device discovery or remote pairing is involved.
- On plain HTTP, some browsers restrict clipboard access, wake locks and app installation. Set a dedicated display to stay awake. The installable offline app lives on the public HTTPS site.
- The room clock advances independently of open tabs. Each screen samples the controller clock, draws locally and resynchronizes after reconnecting. A disconnected screen cannot send commands. A controller restart resets the in-memory session. It does not resume a class.

## Add hardware one output at a time

Add either or both sections to that same JSON object. The addresses and preset numbers below are examples. Check your presets, start at low volume and rehearse in an empty room before a class.

```json
{
  "listen": "192.168.1.20:3737",
  "coaches": ["192.168.1.21"],
  "wled": {
    "url": "http://192.168.1.30",
    "base": 1,
    "work": 2,
    "rest": 3
  },
  "sonos": {
    "home_assistant": "http://192.168.1.40:8123",
    "entity": "media_player.gym",
    "volume": 25
  }
}
```

### WLED

Save three distinct presets in WLED, using IDs 1 through 250. Choose a steady base and a clear colour for each change. The controller posts a [one-cycle playlist](https://kno.wled.ge/interfaces/json-api/) to `/json/state`. The return to the base preset runs on the strip itself.

| Event | Preset | Sonos |
| --- | --- | --- |
| Preview, Ready or count-in | No change | Silent |
| Work begins | Work | Go |
| Rest or rotation begins | Rest | Rest |
| Workout completes | Rest | Finish |
| Pause or reset during a colour cue | Base | No new alert |

The colour lasts at most three seconds and ends sooner for a shorter block. A resumed block does not repeat the last signal. Timing changes during the last 3.25 seconds of a block are restricted to keep its next cue predictable. The public preview also shows the local countdown ticks. They never flash WLED.

### Sonos via Home Assistant

Set `listen` to the controller computer’s private LAN address, even when Home Assistant runs on the same machine. The speaker fetches the sound itself and cannot use the computer’s loopback address.

Set `PROGG_HA_TOKEN` in the controller process environment using your secret manager. Use a Home Assistant access token for a dedicated account. Keep the token out of configuration files, logs, URLs and browsers. Use a trusted network or a local HTTPS Home Assistant endpoint with a trusted certificate.

The controller calls [Home Assistant’s Sonos announcement action](https://www.home-assistant.io/integrations/sonos/#playing-media), with `announce` enabled and the chosen alert volume. Make sure the speaker can reach the printed controller address. It downloads [Go](../crates/gym/cues/go.mp3), [Rest](../crates/gym/cues/rest.mp3) and [Finish](../crates/gym/cues/finish.mp3) from `/cues/`. The feature lowers playing music during an announcement on supported setups. No queue replacement, music selection or permanent volume change is requested. The tablet is silent while this output is configured.

Allow for speaker buffering. The controller sends a command at a boundary. Physical sound and light latency depend on the network and devices. Test your own installation. The included integration tests use local HTTP stand-ins and never call configured hardware.

## How to verify a change

Run `npm run check` and `npm run test:ui` after installing the browsers listed in the [README](../README.md#build-and-test). The second command launches the `mock_hardware_room` fixture skipped by the Rust unit tests. Only this test process can run the simulated speaker on loopback. The tests exercise a late display, pause, skip, resume, refresh, a read-only command refusal, silent preview, a failed WLED request and a 21-second workout with a one-second rest.

The [Rust timeline](../crates/clock/src/lib.rs) determines block boundaries, display seconds and cue lengths. The [room session](../crates/gym/src/session.rs) validates commands against the active revision. The [output adapters](../crates/gym/src/outputs.rs) process the newest cue without holding the timer lock. The [three tones](../crates/gym/tones.sh) can be regenerated with FFmpeg.
