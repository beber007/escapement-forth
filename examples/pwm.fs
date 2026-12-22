\ PWM on a Pico 2 and on the SoC of escapement-core, which have the same registers; the
\ SoC has slices 1, 2 and 4 only, on GPIO 2, 3, 4 and 25. A slice counts 0 to TOP and
\ back, a pin high while the count is below its level. With a divider of 8 a count is
\ 53.3 ns on both: 150 MHz / 8 on the Pico 2, every cycle of the SoC's 18.75 MHz. Not on
\ a Pico: its PWM is elsewhere. Paste this first, once.
$40020000 constant resets
$40028000 constant io
$400A8000 constant pwm-base
: slice ( gpio -- pwm ) 2 / 7 and $14 * pwm-base + ;
: pwm-setup ( -- ) $10000 resets $3000 + ! begin resets 8 + @ $10000 and until ;
\ pwm ( top gpio -- ): the pin given to its slice, the slice started, the pin low. The
\ period is TOP + 1 counts.
: pwm ( top gpio -- )
  dup 8 * 4 + io + 4 swap !
  slice >r 0 r@ ! $80 r@ 4 + ! r@ $10 + ! 0 r@ $C + ! 1 r> ! ;
\ level ( n gpio -- ): high for n counts of each period, the other pin of the slice kept.
: level ( n gpio -- )
  dup slice $C + >r 1 and if
    16 lshift r@ @ $FFFF and or
  else
    $FFFF and r@ @ $FFFF0000 and or
  then r> ! ;
: pwm-off ( gpio -- ) dup slice 0 swap ! 8 * 4 + io + 5 swap ! ;
\ The LED, GP25, dimmed: a period of 1000 counts, 53 us, high 100 of them.
\ pwm-setup 999 25 pwm 100 25 level
