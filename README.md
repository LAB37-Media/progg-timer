# Progg Timer

A gym timer for your browser. Run a class on a big screen, share an editable workout as a PNG or take the whole timer offline in one HTML file.

**[Try a four-station class](https://timer.progg.app/#gym1=%5B%22Stations%22%2C%22Engine%20circuit%22%2C60%2C20%2C2%2C10%2C%5B%22SkiErg%22%2C%22Row%22%2C%22Sled%20push%22%2C%22Wall%20balls%22%5D%5D)** · [Open the timer](https://timer.progg.app/) · [Download for offline use](https://github.com/LAB37-Media/progg-timer/releases/latest/download/Progg-Timer.html)

[![Progg Timer’s room preview during a 20-second rotation. Each group has a different destination.](examples/Room.png)](https://timer.progg.app/#gym1=%5B%22Stations%22%2C%22Engine%20circuit%22%2C60%2C20%2C2%2C10%2C%5B%22SkiErg%22%2C%22Row%22%2C%22Sled%20push%22%2C%22Wall%20balls%22%5D%5D)

Open the class and press **Preview**. Three seconds later, the clock switches from work to rotation and shows all four groups where to go. Preview is silent. **Exit** takes you back to Ready.

Built by [Erik](https://github.com/delarc0) at [LAB37](https://github.com/LAB37-Media). Free to use, no account required.

## When your back is to the clock

Halfway through a sled push, you’re looking at the floor. We wired the clock to WLED so you can see the changeover anyway. Three white pulses, red to rotate, then back to pink and blue.

[![The same gym during one changeover. White lights at 3, 2, 1, red at ROTATE, then pink and blue with 27 seconds left. Miami circuit has five stations, 3:30 work, 0:30 to rotate and two laps.](examples/Miami-circuit.png)](https://timer.progg.app/#gym1=%5B%22Stations%22%2C%22Miami%20circuit%22%2C210%2C30%2C2%2C10%2C%5B%22RowErg%22%2C%22SkiErg%22%2C%22Air%20runner%22%2C%22Sled%20push%22%2C%22Wall%20balls%22%5D%5D)

**The photo is a workout card.** Drop the [original PNG](https://raw.githubusercontent.com/LAB37-Media/progg-timer/main/examples/Miami-circuit.png) into [Progg Timer](https://timer.progg.app/) or [open the workout](https://timer.progg.app/#gym1=%5B%22Stations%22%2C%22Miami%20circuit%22%2C210%2C30%2C2%2C10%2C%5B%22RowErg%22%2C%22SkiErg%22%2C%22Air%20runner%22%2C%22Sled%20push%22%2C%22Wall%20balls%22%5D%5D). Choose **Preview → Rotate** to see where all five groups go.

The public timer simulates the lights. The gym uses a separate local controller.

<details>
<summary>See how to load and share a workout from a PNG</summary>

[Download the workout card](https://github.com/LAB37-Media/progg-timer/releases/latest/download/Engine-circuit.png) and drop it onto [the timer](https://timer.progg.app/). On a phone, choose **Share → Open workout card**. Change a station, save a new PNG and send it to the next coach.

[![A five-minute clock loads the circuit from a PNG and previews the first changeover](examples/Load-a-workout.gif)](https://timer.progg.app/#gym1=%5B%22Stations%22%2C%22Engine%20circuit%22%2C60%2C20%2C2%2C10%2C%5B%22SkiErg%22%2C%22Row%22%2C%22Sled%20push%22%2C%22Wall%20balls%22%5D%5D)

The original PNG stores the settings in a text chunk. A screenshot loses that data, and some messaging apps strip it. Include the workout link when sharing. Short links also appear on the card as a QR code. Anyone with the file or link can read the workout.

</details>

## Set the clock

| What you want | Choose |
| --- | --- |
| Ten minutes of work or a timed warm-up | **Timer → Count down** for an AMRAP or a countdown |
| Finish a task as fast as possible | **Timer → Count up** for an uncapped clock. Add a cap if needed. Press **Finish** to freeze your result. |
| A new set at fixed intervals | **Rounds → Every**. Pick 1:00 for EMOM or [try six sets every 90 seconds](https://timer.progg.app/#gym1=%5B%22Rounds%22%2C%22Rounds%22%2C90%2C0%2C6%2C10%2C%5B%5D%5D). |
| Timed work with a separate rest | **Rounds → Work + rest**. Pick Tabata for eight sets of 20 seconds on and 10 seconds off. |
| Groups moving between stations | **Stations**. Add two to six stations or paste the list into the first field. |

Tap the digits or **Edit** to change the timing, including the count-in. The total includes the count-in and skips the final rest. A count-up result excludes the count-in.

**Start** enables countdown and transition tones. The speaker button mutes them on this device. While paused you can skip a block or end the workout. In full screen, Space starts, pauses or resumes. Tap the display or press Escape to return to the controls.

## Offline use

Save [Progg-Timer.html](https://github.com/LAB37-Media/progg-timer/releases/latest/download/Progg-Timer.html) and open it in a desktop browser. It includes the fonts, sounds, editor, sample class and preview. Use **Share → Save timer** to save a standalone copy with your own workout.

The hosted version opens on a five-minute countdown. **Share → Copy link** stores the workout in the URL fragment. Opening a link or card always waits for you to start.

## Inspect the cues

In **Preview**, choose **Rotate → Inspect cues**. In the four-station Engine circuit, the first rotation starts at 1:10 and group A moves to Row. In the five-station Miami circuit, it starts at 3:40 and group A moves from RowErg to SkiErg. The preview changes colour for three seconds.

Run either command from the repository root to generate the [44 cues](examples/Engine-circuit-cues.json) for the Engine circuit or the 81 cues for the Miami circuit.

```sh
node source/inspect.mjs examples/Engine-circuit.png
node source/inspect.mjs examples/Miami-circuit.png
```

[The clock](source/clock.js) resolves elapsed time into blocks. [The cue generator](source/events.js) assigns groups, tones and scene durations. Each event has a millisecond offset from Start. The [card reader](source/workout.js) restores an editable plan.

This version runs in one browser. The room and lighting are simulated. It sends no device commands and has no remote control or live programming connection.

## Build and test

The release was built with Node.js 26. To build the offline file at `dist/index.html`, run `npm run build`. The timer has no runtime package dependencies.

```sh
npm ci
npm run check
npx playwright install chromium firefox webkit
npm run test:ui
```

To build the static site in `dist/site`, run `node source/site.mjs` after the build. Host the contents of that directory on your own domain.

If you find a timing issue, include the browser, the expected changeover and the time it actually happened. A small sample workout with fictional station names helps us reproduce it.

## License

[MIT](LICENSE) © 2026 LAB37 Media AB. Inter numerals, Big Shoulders, Space Mono and Instrument Sans retain their [font licenses](source/fonts/). The [QR encoder](source/vendor/LICENSE) is by Kazuhiko Arase. The HTML file includes the notices. The Progg and LAB37 names and logos identify the original project.

The MIT license covers the software. The gym photographs in the [Miami workout card](examples/Miami-circuit.png) are separate from that license.
