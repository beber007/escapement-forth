\ SPI0 as a master, 8 bits a frame, on a Pico 2 and on the SoC of escapement-core, which
\ have the same registers (an Arm PL022). On the Pico 2 it is on GP16 (RX), GP17 (CSn),
\ GP18 (SCK) and GP19 (TX); on the ULX3S on J1, gp[6] TX, gn[6] RX, gp[7] SCK, gn[7]
\ CSn. Not on a Pico: its SPI0 is elsewhere. Paste this first, once.
$40020000 constant resets
$40028000 constant io
$40038000 constant pads
$40080000 constant spi0
: spi-pin ( gpio -- ) dup 8 * 4 + io + 1 swap ! 4 * 4 + pads + $100 swap $3000 + ! ;
\ spi-setup ( scr mode -- ): a bit every 2 * (1 + SCR) cycles of the peripherals' clock,
\ 150 MHz on the Pico 2, 18.75 on the SoC; mode 0 to 3, SPO and SPH.
: spi-setup ( scr mode -- )
  $40000 resets $3000 + ! begin resets 8 + @ $40000 and until
  20 16 do i spi-pin loop
  6 lshift swap 8 lshift or 7 or spi0 ! 2 spi0 $10 + ! 2 spi0 4 + ! ;
: spi ( byte -- byte )
  begin spi0 $C + @ 2 and until spi0 8 + !
  begin spi0 $C + @ 4 and until spi0 8 + @ ;
\ The loop inside the PL022, for a check without wiring: what is sent comes back.
: spi-loop ( flag -- ) spi0 4 + @ 1 invert and swap 1 and or spi0 4 + ! ;
\ 0 3 spi-setup  true spi-loop  $A5 spi .  false spi-loop  $9F spi .
