# How it works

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

## Trial, then promotion

A new word is on trial. It runs and its time is measured, but nothing is guaranteed.

`promote` guarantees it (but see [what can break this](limits.md)), once the word has run
ten times and never over budget. Its worst case becomes the longest run measured, plus a
quarter, plus 1 µs. The promotion is refused if all promoted words, plus the slots' own
cost, would take more than 70 % of the processor. That cost is 8 µs per release (6.6 to
7.3 µs measured on the Pico, [Escapement's issue
#40](https://github.com/beber007/escapement/issues/40), step 1, before the events). Once
a word is bound to an [event](#on-an-event), the events' share, 10.2 %, counts in it too,
and 2.5 % more once an event has a pin.

Words on trial count too. Each one takes its budget, a tenth of its period. All the
budgets, plus the slots' own cost, must fit in 95 % of the processor. Past that, `every`
says `processor full` and `promote` says `refused, with trials`. `slots` shows this total.

So nine words on trial at most, whatever their periods, or eight once a word is bound to
an event. A word on trial that failed keeps its share until you `stop` it.

Without this rule, words on trial made promoted words miss their deadlines. We measured
this on a Pico W.

## On an event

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
  is not cut ([Limits](limits.md)).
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
0 restarted. On a Pico 2, events asked for by a pin and with `after` have run. On a Pico W
on 2026-12-29, the image in RAM and the console on USB, 336 signals from a slot made 336
runs, `after` ran its word from the console and from a slot, and a word that loops was cut
at 503 µs. A word faulted on an event: core 0 was restarted, and then a signal and an
`after` from the console each ran their word. With the console on Bluetooth, the same day,
859 signals from a slot made 859 runs, at most 23 µs after the signal, and 430 falls of a
pin made 430 runs, at most 1.01 ms after the edge, as on USB. The link stayed up while core
0 was restarted. `on-rise` was not tried over Bluetooth.

`on-rise` and `on-fall` ran on a Pico and on a Pico 2 on 2026-12-27, the image in RAM, on
the edges of a pin the board drove itself: 200 edges, 200 runs, each at most 1.03 ms after
its edge, and an edge seen after a restart of core 0. On a Pico W on 2026-12-29, 243
falls and 244 rises made as many runs, each at most 1.01 ms after its edge.

One part of
[issue #65](https://github.com/beber007/escapement-forth/issues/65) is missing: a word run
by the I2C.

On [escapement-core](https://github.com/beber007/escapement-core)'s SoC the events run in
its M-mode build only, and ran on its FPGA board on 2026-12-25. `on-rise` and `on-fall`
are not there yet.

## The budget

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

## Errors, `catch` and `throw`

`catch` and `throw` use the standard codes (Forth 2012, 9.3.5). For example,
`division by zero` is caught as -10. A budget, a break and a stall are not caught: they
stop the word.

`every` on a period whose four slots are taken says `period full`, and so does `event` when
its four are. `catch` gives -257, a
code of our own, so it is not confused with a full dictionary (-8). `processor full` gives -258.

A slot stopped by `throw` shows `failed: thrown`, without the number.

## Other words

`abort`, `s"`, `type`, `char`, `[char]`, `>r`, `r>`, `r@`, `?dup`, `2dup`, `2drop`, `0<>`,
`/mod`.

- At the console, `s"` keeps its text until the next `s"`.
- `>r` has its own stack, separate from return addresses and loops. `r>` never gives a
  return address.
- What is left on that stack is dropped when the word run from the console or a slot
  ends, and when a `catch` ends.
- Inside a `catch`, `r>` and `r@` only see what was pushed inside it. When `i` or `j`
  is the word that `catch` runs, it reads the loop around the `catch`.

## Saving to flash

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
