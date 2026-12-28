<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.svg">
    <img src="docs/images/banner-light.svg" alt="Escapement Forth: a Forth console for the Escapement real-time kernel" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/beber007/escapement-forth/actions/workflows/build.yml"><img src="https://github.com/beber007/escapement-forth/actions/workflows/build.yml/badge.svg" alt="build"></a>
  <a href="https://github.com/beber007/escapement-forth/actions/workflows/pages.yml"><img src="https://github.com/beber007/escapement-forth/actions/workflows/pages.yml/badge.svg" alt="web page"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-permissive-3fb950" alt="licence"></a>
</p>

<p align="center">
  <a href="https://beber007.github.io/escapement-forth/"><b>Try it in your browser</b></a> ·
  <a href="https://youtu.be/3fMFzSJFBvo">Demo video</a> of the web page, 2 min (<a href="https://youtu.be/f03H2mjgLlU">in French</a>) ·
  <a href="examples/README.md">Examples</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/beber007/escapement">Escapement</a>
</p>

A Forth console on a Raspberry Pi Pico or in a web page. You define a word, Forth's name
for a function, and attach it to a task that runs every 1, 10, 100 or 1000 ms. The word
runs from the next period on, without a rebuild or a restart. The tasks are run by
[Escapement](https://github.com/beber007/escapement), a kernel that always runs the task
with the nearest deadline first.

```forth
1 15 lshift output              \ bit 15 is GP15: an output, with an LED wired to it
: blink  1 15 lshift toggle ;   \ a word that switches it
' blink 100 every               \ run it every 100 ms: Forth answers its number, slot 8
8 promote                       \ a second later, after ten runs: reserve its time
```

A new word is on trial: each run is timed, with a budget of a tenth of the period. The
Forth checks it every 16 words, and cuts a run found over it: a word that loops forever
does not stop the others. `promote` then reserves the word its time. It refuses a word
that went over, or one that would take the promoted words past 70 % of the processor.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/timeline-dark.png">
  <img src="docs/images/timeline-light.png" alt="The timeline of the web page: the 80 ms word long, on the 1 s row, runs in pieces, and the 0.5 ms word busy runs in the gaps every 10 ms" width="100%">
</picture>

<sub>The web page's timeline: `long` takes 80 ms once a second, `busy` 0.5 ms every 10 ms.
The earliest deadline runs first, so `busy` interrupts `long`.</sub>

## Try it

- In a browser: [the web page](https://beber007.github.io/escapement-forth/) runs the
  board's Forth and kernel, with a guided tour.
- On a Pico, a Pico 2 or a Pico W: the web page has the firmware, and connects to the
  board from Chrome or Edge ([how](docs/web-page.md)).
- From the sources: [building](docs/building.md).

[The documentation](docs/README.md) says how it works, what its limits are, and what was
measured. This is a [prototype](https://github.com/beber007/escapement/issues/40),
developed with the help of an AI, whose proposals are checked by the tests and on the
board.

## Licence

See [LICENSE](LICENSE), the same as Escapement's. The Pico W's image also includes code
that may be used only on Raspberry Pi hardware ([its licences](docs/licences.md)).
