\ The SHT40 or SHT41 of sht4x.fs, read on events, which after asks for.
\ ask starts a measure every second. 10 ms later fetch sends the read, and 2 ms later take
\ has its bytes. No word waits, and none runs between two measures. Paste i2c.fs first.
1 i2c-port constant bus   \ the port: 1 for I2C1, 0 for I2C0
16 constant fetching  17 constant taking   \ the slots event gives, no other event bound
variable temp  variable humid  variable bad  variable good
: crc8 ( crc byte -- crc )
  xor 8 0 do
    dup $80 and if 1 lshift $31 xor else 1 lshift then $FF and
  loop ;
: crc-ok? ( high low crc -- flag ) >r swap $FF swap crc8 swap crc8 r> = ;
: >temp ( raw -- centi-degrees ) 17500 * 65535 / 4500 - ;
: >humid ( raw -- centi-percent ) 12500 * 65535 / 600 - 0 max 10000 min ;
: received ( -- n ) bus $78 + @ ;
: byte bus data @ $FF and ;
: raw ( -- raw flag ) byte byte byte >r 2dup r> crc-ok? >r swap 8 lshift or r> ;
: failed? ( -- flag )   \ the sensor did not answer: this measure is given up
  bus aborted? dup if bus clear-abort 1 bad +! then ;
\ The measure takes 8.3 ms at most, the read 0.7 ms on the bus.
: ask
  begin received while byte drop repeat   \ what a take cut at its budget left
  $2FD bus data !  fetching 10 after ;
: fetch
  failed? if exit then
  5 0 do $100 bus data ! loop $300 bus data !  taking 2 after ;
: take
  failed? if exit then
  received 6 <> if 1 bad +! exit then
  raw if >temp temp ! else drop 1 bad +! then
  raw if >humid humid ! 1 good +! else drop 1 bad +! then ;
: .n ( n -- ) 10 /mod ?dup if recurse then 48 + emit ;
: .centi ( n -- )
  dup 0< if 45 emit negate then
  100 /mod .n 46 emit dup 10 < if 48 emit then .n ;
: show temp @ .centi ." C  " humid @ .centi ." %  " bad @ . ." bad" cr ;
bus i2c-setup
$44 bus i2c-to
' fetch event
' take event
' ask 1000 every
' show 1000 every
slots
