# Examples

Forth words written with `@` and `!` on the chip's registers: for I2C sensors and a display, and for the PWM and SPI0 of a Pico 2.

## I2C

The Grove Shield for Pi Pico has two I2C ports: I2C0 on GP8 (SDA) and GP9 (SCL), and I2C1 on GP6 and GP7. The bus runs at 100 kHz. Set the shield's switch to 3.3 V.

Paste `i2c.fs` into the web page's console, once. Without a board, the web page simulates the bus and the three modules, on both ports. Then paste the other I2C files. Their first lines name their port: `1 i2c-port constant bus` for I2C1. Change the number if the module is on the other port. `oled.fs` has no such line: it uses the port of `hub.fs`. Each of `sht4x.fs`, `sht4x-after.fs` and `adxl345.fs` takes a port for itself. `hub.fs` serves both sensors on one port.

| File | Sensor | Address |
|---|---|---|
| `i2c.fs` | Bus set-up, and `i2c-scan`, which prints the addresses that answer on a port: `0 i2c-scan` | |
| `sht4x.fs` | SHT40 or SHT41: temperature and humidity, once a second. Port I2C1 | `$44` |
| `sht4x-after.fs` | The same sensor, read on [events](../docs/how-it-works.md#on-an-event): the measure asked once a second, then read 10 ms later with `after`. Instead of `sht4x.fs`, no other event bound. Port I2C1 | `$44` |
| `adxl345.fs` | ADXL345: acceleration in mg, read every 10 ms, shown once a second. Port I2C0 | `$53` |
| `hub.fs` | The SHT4x, the ADXL345 and a display on one port, through a Grove I2C Hub. One word serves the bus, one exchange every 10 ms. Port I2C1 | `$44`, `$53` |
| `oled.fs` | Grove OLED Display 0.96" (SSD1315), on the bus of `hub.fs`: the temperature, the humidity and the acceleration, 8 lines of 21 characters. Paste `hub.fs` first | `$3C` |

`slots` gives the words' numbers. `promote` then reserves them their share of the processor, but for the words on an event, which have theirs from the start.

Tried on a Pico 2, with a SHT41 on I2C1 and an ADXL345 on I2C0. Both ran together, with no failed read.
Then all three on I2C1, through the hub. No failed exchange. The bus word took 89 µs at most, every millisecond, against a budget of 100 µs.

Tried on a Pico too, all three on one port through the hub. A turn of the bus word takes up to 218 µs there. That is over a budget of 100 µs, so on a Pico the word ran every 10 ms, with a budget of 1 ms. There the display's set-up took about 1.9 s, and a full screen about 2.5 s.

The word now runs every 10 ms on every chip, so the display takes as long on a Pico 2 as on a Pico. 89 µs on a Pico 2 left little of its budget. escapement-core's SoC is a RISC-V core that answers as an RP2350. In its simulation, at the 12.5 MHz it then ran at (2026-12-14), all three on I2C1 with `oled.fs`, every run of the word at 1 ms went over its budget of 100 µs and was cut. At 10 ms the display was written, but a turn took up to 1,011 µs, and 36 of 479 runs went over the budget of 1 ms and were cut. That clock is twelve times slower than a Pico 2's 150 MHz. The SoC now runs at 18.75 MHz, eight times slower. The figures above at 1 ms on a Pico 2 were measured before the word ran every 10 ms.

## PWM and SPI

These two files run on a Pico 2 and on escapement-core's SoC, which has these registers at the same addresses. The SoC's PWM has slices 1, 2 and 4 only, on GPIO 2, 3, 4 and 25. They do not run on a Pico, whose PWM and SPI0 are at other addresses, nor on the web page. They need no other file.

| File | What it drives |
|---|---|
| `pwm.fs` | The PWM: `pwm` starts a pin's slice, `level` sets how long the pin stays high |
| `spi.fs` | SPI0 as a master, 8 bits a frame. `spi-loop` loops it inside the chip, for a check without wiring |

The comments of `spi.fs` give its pins on each and its clock. `pwm.fs` takes the pin as an argument: its last lines dim the LED on GP25.
