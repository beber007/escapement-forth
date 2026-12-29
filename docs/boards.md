# What runs where

"Yes" means that it is there or, for an example, that it runs there. "Not tried" means
that no trial on that board is noted. The pages linked below give most of the trials,
the commits the others.

| | Pico | Pico 2 | Pico W | Web page |
|---|---|---|---|---|
| The Forth, the periodic slots, trial and `promote` | yes | yes | yes | yes |
| Events: `event`, `signal`, `after` | yes | yes | yes | yes |
| `on-rise`, `on-fall` | yes | yes | yes | on what `high`, `low` and `toggle` do |
| `save`, `unsave`, `boot` | yes | yes | yes | no flash |
| The console | USB, UART0 | USB, UART0 | USB, Bluetooth, UART0 | the page's own |
| The I2C examples | yes | yes | not tried | yes, simulated |
| `sht4x-after.fs` | on bytes made up, no sensor | yes | not tried | yes, simulated |
| `pwm.fs`, `spi.fs` | no | yes | no | no |

No image here drives the radio of a Pico 2 W. On 2026-12-29, a Pico 2 W that already ran
this Forth, its build not noted, took `hub.fs` with `oled.fs`, then `sht4x-after.fs`, over
USB. An SHT41, an ADXL345 and the OLED were on its I2C1. No exchange failed, in 60 s of the
first two files, then in 21 reads of the third. With the first two, the display showed the
measures.

The Pico W's image is the Pico's, plus its radio. See [How it
works](how-it-works.md#on-an-event), [The web page](web-page.md) and [the
examples](../examples/README.md). `save` and `boot` were tried on a Pico W on
2026-10-24, before the radio and with a store of 16 KB, and `save` on a Pico 2 on
2026-11-10, with today's 128 KB.

[escapement-core](https://github.com/beber007/escapement-core)'s SoC runs this Forth too:
see its `sw/forth/README.md`.
