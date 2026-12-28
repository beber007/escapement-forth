# Building and checking

## What you need

| To build | Tools |
|---|---|
| the host tests | `make` and a C compiler with the address and undefined sanitizers, gcc or clang |
| a board's image | `make`, `arm-none-eabi-gcc` and `python3`; for the Pico W, also `openssl` or Python's PyCryptodome |
| the web page | `make`, a clang with the wasm32 target, and `wasm-ld`. On a Mac, Homebrew's `llvm` and `lld` have both. `make -C web serve` also takes `python3` |
| the web page's tests | Node or JavaScriptCore; Chrome, `perl`, `curl` and `python3` for `make -C web page` |

The CI builds the images in Escapement's container, `ghcr.io/beber007/escapement-ci:3`,
which has the ARM toolchain and the host's compilers. A UF2 needs no probe. An image
loaded into SRAM needs a debug probe and OpenOCD.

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

## How it is checked

| Level | What it establishes | When |
|---|---|---|
| Host tests | the Forth and the slots on the host, with the sanitizers, under gcc and clang | each push to main and each pull request (gcc) |
| Pico, Pico 2 and Pico W images | the three firmwares build, with Escapement's CI image | each push to main and each pull request |
| WebAssembly | the web page's Forth and kernel run under Node, in three clock modes, every step of the tour is played, and the I2C model replays exchanges recorded on a Pico | each push to main and each pull request |
| Browser | the web page in a headless Chrome, in English and in French: its first step runs and each step fits a 1280 by 680 window without a scroll | each push to main and each pull request |
| On a Pico | `tools/smoke.fs` and `tools/restart.fs` on Escapement's test bench, read over SWD | by hand, not at each commit |
