<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.svg">
    <img src="docs/images/banner-light.svg" alt="Escapement Forth: a Forth console for the Escapement real-time kernel" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/beber007/escapement-forth/actions/workflows/build.yml"><img src="https://github.com/beber007/escapement-forth/actions/workflows/build.yml/badge.svg" alt="build"></a>
  <a href="https://github.com/beber007/escapement-forth/actions/workflows/pages.yml"><img src="https://github.com/beber007/escapement-forth/actions/workflows/pages.yml/badge.svg" alt="web page"></a>
  <img src="https://img.shields.io/badge/language-C-555555" alt="C">
  <img src="https://img.shields.io/badge/language-Forth-555555" alt="Forth">
  <img src="https://img.shields.io/badge/RP2040-Cortex--M0%2B-c51a4a?logo=raspberrypi&logoColor=white" alt="RP2040">
  <img src="https://img.shields.io/badge/RP2350-Cortex--M33-c51a4a?logo=raspberrypi&logoColor=white" alt="RP2350">
  <img src="https://img.shields.io/badge/browser-WebAssembly-654ff0?logo=webassembly&logoColor=white" alt="WebAssembly">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-permissive-3fb950" alt="licence"></a>
</p>

<p align="center">
  <a href="https://beber007.github.io/escapement-forth/"><b>Try it in your browser</b></a> ·
  <a href="https://youtu.be/3fMFzSJFBvo">Demo video</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#limits">Limits</a> ·
  <a href="#building">Building</a> ·
  <a href="https://github.com/beber007/escapement">Escapement</a>
</p>

A Forth console for the [Escapement](https://github.com/beber007/escapement) real-time
kernel, on a Raspberry Pi Pico. You type a word and attach it to one of the periodic
tasks created before the kernel started, while the kernel keeps running.

A word attached with `every` runs on the next release of its task, with no rebuild and no
restart. A new word is timed on trial. `promote` then reserves it a share of the
processor, or refuses. A word that runs too long is cut off. A word that loops forever
does not stop the others.

This is a prototype: step 3 of [Escapement's issue #40](https://github.com/beber007/escapement/issues/40).

[![The demo video](https://img.youtube.com/vi/3fMFzSJFBvo/hqdefault.jpg)](https://youtu.be/3fMFzSJFBvo)

<sub>[Watch the demo](https://youtu.be/3fMFzSJFBvo) (2 min), or [in French](https://youtu.be/f03H2mjgLlU). It runs on the web page, which uses the same Forth, slots and kernel as the board.</sub>

## Figures

| | |
|---|---|
| Pico image | 33,464 bytes of code and constants (Forth, slots, console, kernel), and 104,656 bytes of RAM reserved at build time, 94,208 of them for the dictionary. GCC 16.2, 2026-12-24 |
| Slots' own cost | 8 µs charged to each release, against 6.6 to 7.3 µs measured on the Pico ([issue #40](https://github.com/beber007/escapement/issues/40), step 1), before the words run on an event. These add nothing measurable (Pico, 2026-12-24), but for the look at their pins, counted apart ([On an event](#on-an-event)) |
| Budget check | About 13 % at most, on an empty `do loop`: 1,000 turns took 466 µs at the console and 529 µs in a slot (Pico W, 2026-10-24; the two cores' work was not quite the same) |
| Restart of core 0 | 3 to 4 ms for core 1 to notice that core 0 is stuck and restart it, keeping the dictionary, the slots and the console; 5 ms more if interrupts are masked or the core faulted |

## The timeline

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/timeline-dark.png">
  <img src="docs/images/timeline-light.png" alt="The timeline of the web page: the 80 ms word long, on the 1 s row, runs in pieces, and the 0.5 ms word busy runs in the gaps every 10 ms" width="100%">
</picture>

<sub>A capture of the [web page](https://beber007.github.io/escapement-forth/). `long` takes 80 ms once a second. `busy` takes 0.5 ms every 10 ms. Under EDF the kernel runs the earliest deadline first, so `long` runs in pieces and `busy` keeps its rhythm.</sub>

## How it works

The Pico has two cores:

```mermaid
flowchart LR
  you["you, on USB, Bluetooth or UART0"] --> c1["core 1<br>Forth console"]
  c1 -- "every, promote, stop" --> slots["slots<br>4 per period"]
  c0["core 0<br>hard kernel, EDF"] --> tasks["tasks of 1, 10, 100, 1000 ms"]
  tasks --> slots
  c1 -. "watches, restarts if stuck" .-> c0
```

- **Core 0** runs Escapement's hard kernel (EDF) and the slots (`src/slots.c`). There is
  one task per period, 1, 10, 100 and 1000 ms, and each task has four slots. Four more slots run on an event ([below](#on-an-event)).
- **Core 1** runs the console: a small indirect-threaded Forth (`src/forth.c`) on the Pico's
  USB while a program has that port open. Otherwise, on a Pico W, it is on Bluetooth while a
  web page is connected. Otherwise it is on UART0 (GP0 TX, GP1 RX, 115200 8N1). It has no kernel. An interrupt every millisecond watches core 0 and reads the ports. Ctrl-C stops the running word, or clears the line.

```forth
\ board words: output high low toggle pins ( masks: 1 15 lshift is GP15 )
\ ms spend overruns restarts starts dropped fault ( fault: a HardFault, to test the restart )
variable n
: tick  1 n +! ;
' tick 10 every      \ slot 4, on trial: runs every 10 ms, its time is measured
slots                \ for each slot: runs, longest run
4 promote            \ guaranteed if it passes both limits below
4 stop
```

### Trial, then promotion

A new word is on trial. It runs and its time is measured, but nothing is guaranteed.

`promote` guarantees it, once the word has run ten times and never over budget. Its worst
case becomes the longest run measured, plus a quarter, plus 1 µs. The promotion is refused
if all promoted words, plus the slots' own cost, would take more than 70 % of the
processor. That cost is 8 µs per release (6.6 to 7.3 µs measured on the Pico, issue #40
step 1, before the events). Once a word is bound to an [event](#on-an-event), the events'
share, 10.2 %, counts in it too, and 2.5 % more once an event has a pin.

Words on trial count too. Each one takes its budget, a tenth of its period. All the
budgets, plus the slots' own cost, must fit in 95 % of the processor. Past that, `every`
says `processor full` and `promote` says `refused, with trials`. `slots` shows this total.

So nine words on trial at most, whatever their periods, or eight once a word is bound to
an event. A word on trial that failed keeps its share until you `stop` it.

Without this rule, words on trial made promoted words miss their deadlines. We measured
this on a Pico W.

### On an event

A word can also run on an event instead of a period:

```forth
: press  1 20 lshift toggle ;
1 20 lshift output   \ GP20, for press to change
' press event        \ slot 16, run only when asked for
16 signal            \ asks for a run now, from the console or from another word
16 200 after         \ runs it in 200 ms
16 1 15 lshift on-fall   \ runs it when GP15 falls (on-rise: when it rises)
16 stop
```

- There are four such slots, 16 to 19. Each one is an event-driven task of the kernel.
- A run may take 500 µs. Past that it is cut, as a run of any other slot is.
- The first word bound to an event reserves a share for all four, 10.2 % of the processor:
  500 µs in each 5 ms, and the slots' own cost. It is given back once the four are free.
  `event` says `processor full` if it does not fit in the 70 % of the promoted words, or
  in the 95 % of all the budgets.
- The kernel gives each run a deadline that keeps the events within that share (its total
  bandwidth server), so a burst of signals does not make a promoted word late. It is not a
  ceiling: if nothing more urgent waits, four events signaled together run one after the
  other, 2 ms in all. As for the other slots, a word that does not reach the budget check
  is not cut ([Limits](#limits)).
- An event is never on trial: its share is reserved from the start, and `promote` answers
  `not on trial`.
- Several signals before the word runs make one run. A second `after` replaces the first,
  if both come from the console, or both from slots.
- `on-rise` and `on-fall` take a slot and a mask of pins, at the console only. A new mask
  replaces the one before for that edge, and `0` removes it. `stop` removes both. The chip
  keeps the edges, even of a pulse too short for `pins` to see, and the 1 ms task looks at
  them at each release: the signal waits for that, and the edges in between make one run.
  No interrupt is used, so a pin that bounces cannot flood the processor. This look counts
  for 25 µs each ms, 2.5 % of the processor, while an event has a pin: `on-rise` and
  `on-fall` say `processor full` if it does not fit. It took 4.4 µs on the Pico with one
  pin and 7.7 with all, `on-fall` alone and no edge coming (2026-12-27). A button may still
  run the word more than once as it bounces, and needs a pull resistor: these words set
  none. On the web page all pins are outputs, and only `high`, `low` and `toggle` make
  edges.
- A run cut at its budget is not run again by itself: the word waits for the next signal.
- Once the slot is stopped, `signal` and `after` on it fail with `bad argument`. A word of
  another slot that calls them then stops on that error, even promoted.
- From the console, a signal waits for the next release of the 1 ms task. From a slot the
  kernel has it at once. The word then runs when its deadline comes first, and not before
  the deadline of its last run.

`examples/sht4x-after.fs` reads a sensor this way: it asks for a measure, and `after` runs
the word that reads it once it is ready. On 2026-12-27, the images in RAM, it ran on a Pico 2
with an SHT4x: `take`, its longest word on an event, took 151 µs at most. On a Pico, with no
sensor, `take` took 308 µs at most on bytes made up.

The events ran on a Pico on 2026-12-24, the image in RAM: signaled from the console and
from a slot, after a delay, cut at the budget, and again after a word of an event had core
0 restarted. On a Pico 2, events asked for by a pin and with `after` have run. On a Pico W,
none yet.

`on-rise` and `on-fall` ran on a Pico and on a Pico 2 on 2026-12-27, the image in RAM, on
the edges of a pin the board drove itself: 200 edges, 200 runs, each at most 1.03 ms after
its edge, and an edge seen after a restart of core 0.

One part of
[issue #65](https://github.com/beber007/escapement-forth/issues/65) is missing: a word run
by the I2C.

On [escapement-core](https://github.com/beber007/escapement-core)'s SoC the events run in
its M-mode build only, and ran on its FPGA board on 2026-12-25. `on-rise` and `on-fall`
are not there yet.

### The budget

Each run has a budget: a tenth of the period on trial, the worst case once promoted,
500 µs on an event. The Forth checks it every 16 words, in `NEXT`. A run over budget is cut
there. The run is counted as over (shown by `slots`), and the word runs again at its next
release, or on an event at its next signal.

- A word on trial that went over cannot be promoted.
- Once promoted, its figures carry on from the trial. A run that ends while it is being
  promoted counts against it.
- A word's time is the clock time, minus the time of the slots that interrupted it. The
  kernel's entries, the interrupts and the slots' own cost stay in it: the load already
  counts them.

<details>
<summary>Errors, <code>catch</code> and <code>throw</code></summary>

`catch` and `throw` use the standard codes (Forth 2012, 9.3.5). For example,
`division by zero` is caught as -10. A budget, a break and a stall are not caught: they
stop the word.

`every` on a period whose four slots are taken says `period full`, and so does `event` when
its four are. `catch` gives -257, a
code of our own, so it is not confused with a full dictionary (-8). `processor full` gives -258.

A slot stopped by `throw` shows `failed: thrown`, without the number.

</details>

<details>
<summary>Other words</summary>

`abort`, `s"`, `type`, `char`, `[char]`, `>r`, `r>`, `r@`, `?dup`, `2dup`, `2drop`, `0<>`,
`/mod`.

- At the console, `s"` keeps its text until the next `s"`.
- `>r` has its own stack, separate from return addresses and loops. `r>` never gives a
  return address.
- What is left on that stack is dropped when the word run from the console or a slot
  ends, and when a `catch` ends.
- Inside a `catch`, `r>` and `r@` only see what was pushed inside it. When `i` or `j`
  is the word that `catch` runs, it reads the loop around the `catch`.

</details>

<details>
<summary>Saving to flash</summary>

`save` stores the dictionary (words and variable values) in the last 128 KB of flash
(`pico/store.c`). The next cold start loads it. `unsave` erases it.

If a saved word is named `boot`, it runs at cold start, unless you press Ctrl-C within
2 s on UART0. Copying the UF2 again also empties the saved words, which is the way out of a
`boot` that stops the console. Slot bindings are not saved, but `boot` can make them again:

```forth
: blink  1 15 lshift toggle ;
: boot   1 15 lshift output  ['] blink 100 every ;
save
```

A store only works with the firmware that wrote it. If the firmware is rebuilt with
different code, different constants or its words laid out differently, it starts with its
built-in words only.

</details>

## In the browser

[The web page](https://beber007.github.io/escapement-forth/) runs the board's Forth, slots and hard kernel (EDF), compiled to WebAssembly (`web/`). Only the layer
below changes:

- the kernel's clock follows the browser's;
- interrupts are taken where the Forth reads the clock;
- the console is the kernel's background task, so the slots interrupt it. On the board
  it has its own core.

A guided tour attaches words, measures them, cuts them, promotes them and refuses them. A
timeline shows what the kernel ran, from a trace the port keeps, and a table shows each
slot against its budget. The times are the browser's, not the Pico's. The browser's own
pauses are left out.

The web page also simulates the RP2040's two I2C controllers. On each port, a SHT41 sensor
answers at `$44`, an ADXL345 at `$53` and a display at `$3C`. The I2C files of
`examples/` run there as on a Pico. The bus times were measured on a Pico. Once something
is sent to a display, the web page draws it under the pins. Paste `i2c.fs`, `hub.fs` and `oled.fs`: the
display of I2C1 shows what the two sensors measure. The web page reads and writes these registers a cell at a time only. A
`c@` on one, or a write to its atomic aliases (+$1000, +$2000, +$3000), gives `bad address`
there. A Pico takes both.

`examples/pwm.fs` and `examples/spi.fs` drive the RP2350's PWM and SPI0. They run on a
Pico 2 and on [escapement-core](https://github.com/beber007/escapement-core)'s SoC, which
has these registers at the same addresses, with fewer PWM slices. They do not run on a
Pico, nor on the web page. On a Pico 2 on 2026-12-17,
`pwm.fs` dimmed the LED on GP25, and `spi.fs`, looped inside SPI0, read back the bytes it sent.

The console can also talk to a real Pico, Pico 2 or Pico W. In Chrome or Edge, click **Connect a Pico**
and choose its serial port. A USB cable is enough: the board has a serial port on its own USB.
UART0, on GP0 and GP1, stays the console's while no program has the USB port open. On a
Pico W, no one must be connected over Bluetooth either.
The board must run this Forth. The web page offers a UF2 for each: hold BOOTSEL while plugging
in the board, then copy the file to the disk that appears. This replaces its firmware.
The image is then copied from the flash to SRAM at each start, and runs from there.
On the Pico, its start is written for the W25Q16JV flash. A board with another flash may not
start.
The console then follows the board. The pins and the slots follow it between two lines, so
they stop while a line runs. The timeline shows the tasks that have words, from events the
board sends while the web page is connected. Its times are then the Pico's. It can have gaps on UART0:
at 115200 baud, words on the 1 ms task nearly fill the link. Bytes 28, 30 and 31 are for the
web page: a word that prints them disturbs it. The tour runs on the board too.

A Pico W can also be reached without a cable, over Bluetooth LE. In Chrome, click **Bluetooth**
and choose "Escapement Forth". The board must be near: a Mac a few metres away never finished
the connection. The board takes one connection at a time. Anyone near can connect: there is
no pairing. If a program opens the board's USB port, it takes the console, and the board
closes the Bluetooth connection at once. Over Bluetooth, the board sends its pins to the web
page as soon as they change, at most every 10 ms, but not while a line runs. If Chrome says
"GATT operation failed", the computer may still remember the services of another firmware on
this board. On a Mac, `sudo pkill bluetoothd` makes it forget them.

A paste of several lines goes one line at a time, each once the one before is answered. The
first line that fails stops the rest. On the board, Ctrl-C stops it too. If a line is over 127
bytes, nothing is sent.

## How it is checked

| Level | What it establishes | When |
|---|---|---|
| Host tests | the Forth and the slots on the host, with the sanitizers, under gcc and clang | each push to main and each pull request (gcc) |
| Pico, Pico 2 and Pico W images | the three firmwares build, with Escapement's CI image | each push to main and each pull request |
| WebAssembly | the web page's Forth and kernel run under Node, in three clock modes, every step of the tour is played, and the I2C model replays exchanges recorded on a Pico | each push to main and each pull request |
| Browser | the web page in a headless Chrome, in English and in French: its first step runs and each step fits a 1280 by 680 window without a scroll | each push to main and each pull request |
| On a Pico | `tools/smoke.fs` and `tools/restart.fs` on Escapement's test bench, read over SWD | by hand, not at each commit |

## Limits

- **The Forth enforces the budget.** The kernel does not (Escapement's issue #17). A word
  written in C is not stopped midway, and a run that is cut keeps what it already did.
  Between two checks, a word can run past its worst case and delay the tasks with later
  deadlines. If it is still running at its next release, the kernel counts an overrun
  (`overruns`) and lets it go on.
- **The check costs up to about 13 %**, on an empty `do loop`: 1,000 turns took 466 µs at
  the console, which has no budget, and 529 µs in a slot (Pico W, 2026-10-24; the two
  cores' work was not quite the same).
- **Memory access.** `@`, `!`, `+!`, `c@` and `c!` can reach the Forth's memory and the
  chip's address map (`pico/console.c`, `ForthMemory`). ROM and flash are read only.
  Cells must be aligned. A misaligned cell, or an address outside these ranges, gives
  `bad address` instead of a fault.
  - Inside them, you can still overwrite the kernel's memory, a peripheral register or a
    compiled definition.
  - Some reads have side effects. `$40034000 @` on the Pico, or `$40070000 @` on the Pico 2, reads the UART and takes a byte from the
    console. Reading the SIO FIFO from a slot takes the soft-restart message, and the
    restart then becomes a hard one.
  - The System Control Space only accepts whole cells.
  - Running a cell of a definition that is not a word (written with `!`, or compiled by an
    immediate word with `,`) faults the core. `execute`, `is`, `every` and `event` check
    their argument against the dictionary first.
- **When core 0 is stuck.** A word in C that never returns, or a fault, holds core 0: the
  budget cannot reach it. Core 1 notices that the 1 ms task has stopped. After 3 to 4 ms
  it restarts core 0 (`pico/restart.c`, step 2 of the issue): first softly, through an
  interrupt that rewrites where the loop returns. If interrupts are masked or the core
  faulted, it uses the NMI and a reset of core 0 alone, 5 ms later.
  - The kernel starts again. The dictionary, the slots and the console are kept (in
    `.noinit`).
  - The word that was running on top is stopped (`failed: stalled`). This may not be
    the culprit: if a 1 ms slot held the core just as its word ended, or between two
    words of its task, another word is stopped, or none.
  - A word that was interrupted midway keeps what it already did. One run on an event then
    starts again from its beginning, without another signal.
- **A looping word at the console** holds the console until Ctrl-C (`interrupted`). Core 0
  is still watched. What the slots print waits in the ring buffer, and what does not fit
  is dropped. `fault` at the console crashes core 1. Its HardFault loop runs above the
  interrupt, so core 0 is no longer watched either. Only a reset of the board brings it
  back.
- **Saving takes about 45 ms** on core 1, while core 0 keeps running. The sectors it needs
  are erased, then written. A variable that a slot writes during the save is stored with
  one of its values. The flash cannot be read while it is written, so `@` on flash gives
  `bad address` then. A read that a slot started just before can still hit the flash
  during the write. Each save wears the flash, which is rated for about 100,000 erases.
- **The 95 % is measured, not proven.** The check comes every 16 words, so a run can pass
  its budget. Slow words on trial took 113 µs for a budget of 100 µs. At 99.8 %, with every
  promoted word cut at its worst case, a Pico W showed no overrun in two runs. A slower
  word in C could use up the margin.
- **Slot output** goes through a 256-byte ring buffer. What does not fit is dropped
  (`dropped`).

## Building

```sh
git clone --recurse-submodules https://github.com/beber007/escapement-forth
make -C test/host run      # the Forth and the slots on the host, with the sanitizers
make -C pico               # pico/build/EscapementForth.elf, loaded into SRAM over SWD,
                           # and EscapementForth.uf2, the same image for the flash
make -C pico BOARD=pico2   # the same for a Pico 2, in pico/build-pico2/
make -C pico BOARD=picow   # a Pico W, with its radio and Bluetooth, in pico/build-picow/
make -C web serve          # the web page on http://localhost:8000, needs clang and wasm-ld
make -C web test           # its WebAssembly under Node (JS=.../jsc JS_ARGS=--)
make -C web page           # it in a headless Chrome, in English and in French
```

Without a UART, `make -C pico SCRIPT=tools/smoke.fs` (or `tools/restart.fs`) builds an
image that types that file at start and keeps the output in RAM.
`tools/smoke_board.sh` reads it over SWD on Escapement's test bench, on an RP2040 only.
It runs OpenOCD with `target/rp2040.cfg` and its rescue reset, which do not fit a Pico 2.

The Pico W's radio firmware is in the flash, at 1 MB. The UF2 file includes it. If you load the
image into SRAM over SWD instead, first write `pico/build-picow/radio.bin` once into the flash,
at `0x10100000`.

The image loads like Escapement's examples (see its `docs/rp2040.md`), with OpenOCD's
`set USE_CORE 0`, so that core 1 runs. Escapement is a submodule, pinned to the commit
this prototype was built on.

On a Pico 2 running this Forth, the probe could not halt core 0: neither `halt` nor
`reset halt` stopped it (2026-11-21). The cause is not known. Do not use the rescue
debug port's restart then: `rescue_reset` of Raspberry Pi's `target/rp2350.cfg`, which
Escapement's Pico 2 tools run first. That day, it left the debug port off until the
board was powered off. Hold BOOTSEL while plugging the board in, then write the image
with `picotool`, as was done that day.

## How this project is built

This project is developed with the help of an AI, as Escapement is. The AI's proposals are checked by the tests and on the board.

## Licence

See [LICENSE](LICENSE), the same as Escapement's.

The Pico W's image includes code under other licences. The licences of cyw43-driver and
BTstack allow its use only on Raspberry Pi hardware:
- [cyw43-driver](https://github.com/georgerobotics/cyw43-driver), the radio's driver and
  firmware, in `lib/cyw43-driver`: see its `LICENSE.RP`.
- [BTstack](https://github.com/bluekitchen/btstack), the Bluetooth stack, in `lib/btstack`:
  see [pico/radio/LICENSE.BTstack.RP](pico/radio/LICENSE.BTstack.RP), Raspberry Pi's licence
  for the Pico W.
- A few files of the [pico-sdk](https://github.com/raspberrypi/pico-sdk), whole or in part,
  in `pico/radio`: see [pico/radio/LICENSE.pico-sdk](pico/radio/LICENSE.pico-sdk).

The Pico and Pico 2 images include none of this code.
