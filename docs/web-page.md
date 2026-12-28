# The web page, and connecting a board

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

The **Editor** tab takes the place of the tour. Write a file, open one, by its button or by
dropping it, or pick one of the examples. Send it whole, or send the line of the caret or the
lines the selection touches (Ctrl-Enter). The lines go as a paste's do. The first that fails is highlighted,
with what the Forth answered. **Stop** stops the sending, frees every slot and turns the
pins off, then says so. In the browser, it waits for a line that still runs, which is cut
after 10 s. A file must be in UTF-8 and hold 256 KB at most.
If its line endings are mixed, saving gives them all the most common one.
A lone CR becomes LF.
The text is kept in the browser between two visits. It is sent to no server.

This Forth cannot forget a word. Before "Send all", the page therefore restarts its own
Forth, unless you clear the box. It does not restart a board: a word already in a slot goes
on with its old definition until you bind the new one.
