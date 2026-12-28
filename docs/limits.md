# Limits and figures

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
  it restarts core 0 (`pico/restart.c`, step 2 of
  [Escapement's issue #40](https://github.com/beber007/escapement/issues/40)): first softly, through an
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
- **Saving takes a while** on core 1: 0.3 to 0.7 s for 60 KB on a Pico 2 (2026-11-10).
  Core 0 keeps running. The sectors it needs are erased, then written. A variable that a slot writes during the save is stored with
  one of its values. The flash cannot be read while it is written, so `@` on flash gives
  `bad address` then. A read that a slot started just before can still hit the flash
  during the write. Each save wears the flash, which is rated for about 100,000 erases.
- **The 95 % is measured, not proven.** The check comes every 16 words, so a run can pass
  its budget. Slow words on trial took 113 µs for a budget of 100 µs. At 99.8 %, with every
  promoted word cut at its worst case, a Pico W showed no overrun in two runs. A slower
  word in C could use up the margin.
- **Slot output** goes through a 256-byte ring buffer. What does not fit is dropped
  (`dropped`).

## Figures

| | |
|---|---|
| Pico image | 33,464 bytes of code and constants (Forth, slots, console, kernel), and 104,656 bytes of RAM reserved at build time, 94,208 of them for the dictionary. GCC 16.2, 2026-12-24 |
| Slots' own cost | 8 µs charged to each release, against 6.6 to 7.3 µs measured on the Pico ([issue #40](https://github.com/beber007/escapement/issues/40), step 1), before the words run on an event. These add nothing measurable (Pico, 2026-12-24), but for the look at their pins, counted apart ([On an event](how-it-works.md#on-an-event)) |
| Budget check | About 13 % at most, on an empty `do loop`: 1,000 turns took 466 µs at the console and 529 µs in a slot (Pico W, 2026-10-24; the two cores' work was not quite the same) |
| Restart of core 0 | 3 to 4 ms for core 1 to notice that core 0 is stuck and restart it, keeping the dictionary, the slots and the console; 5 ms more if interrupts are masked or the core faulted |
