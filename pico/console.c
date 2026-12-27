/* Copyright (c) 2026 Bertrand Hurst. All rights reserved.
** Escapement Forth - a Forth console beside the Escapement real-time OS.
** Distributed under the terms of LICENSE at the root of this repository.
*/
/* File console.c: The platform of the Forth on the Pico (forth_platform.h): the console on
** core 1, the output of both cores, the clock and the pins.
**
** Core 1 runs no kernel. It takes one interrupt, the timer's alarm 3 every millisecond,
** which watches core 0 (restart.c), polls the USB (usb.c) and moves what UART0, the USB
** or, on a Pico W, Bluetooth received into a ring, a Ctrl-C a break of the word the
** console runs (ForthBreak): a word typed at the console that loops holds neither the
** watch nor the console. A fault on core 1 holds both: its HardFault loops,
** above the interrupt. UART0 is on GP0 (TX) and GP1 (RX), 115200 baud,
** 8N1, the pins and settings of Escapement's UART driver. What a slot prints
** on core 0 goes into a ring that core 1 empties between its own lines; full, the ring
** drops the bytes and counts them, since a task must not wait for the console. Slots of
** different periods preempt one another on core 0: each byte goes in with interrupts
** masked, a few instructions long.
**
** Platform version: RP2040 (Raspberry Pi Pico), RP2350 (Raspberry Pi Pico 2).
*/

#include "Escapement.h"
#include "forth.h"
#include "forth_platform.h"
#include "slots.h"
#include "console.h"
#include "restart.h"
#include "usb.h"
#include "chip.h"
#ifdef PICO_W
   #include "radio.h"
   #include "link.h"
#else
   /* The Pico and the Pico 2 have no radio: no program is ever connected over it. */
   #define LinkActive()      0
   #define LinkRoom()        0u
   #define LinkSend(c)       ((void)(c))
   #define LinkPoll(r)       ((void)(r))
   #define LinkDrop()        ((void)0)
#endif

#define UART0_BASE           CHIP_UART0
#define UART_REG(offset)     *((volatile UINT32 *)(UART0_BASE + (offset)))
#define UART_DR              UART_REG(0x00)
#define UART_FR              UART_REG(0x18)
#define UART_IBRD            UART_REG(0x24)
#define UART_FBRD            UART_REG(0x28)
#define UART_LCR_H           UART_REG(0x2C)
#define UART_CR              UART_REG(0x30)
#define FR_TXFF              (1u << 5)
#define FR_RXFE              (1u << 4)
#define LCR_H_WLEN_8         (3u << 5)
#define LCR_H_FEN            (1u << 4)
#define CR_UARTEN            (1u << 0)
#define CR_TXE               (1u << 8)
#define CR_RXE               (1u << 9)

#define RESETS_CLR           *((volatile UINT32 *)(CHIP_RESETS + 0x3000))
#define RESETS_RESET_DONE    *((volatile UINT32 *)(CHIP_RESETS + 0x08))
#define RESETS_UART0_BIT     CHIP_RESET_UART0
#define RESETS_IO_BANK0_BIT  CHIP_RESET_IO_BANK0
/* Four bits a pin: its level low, high, its falling edge, its rising one. The edges stay
** until a one is written to them, whether the interrupt is enabled or not. */
#define GPIO_INTR(n)         *((volatile UINT32 *)(CHIP_GPIO_INTR + 4 * (n)))
#define GPIO_FELL            (1u << 2)
#define GPIO_ROSE            (1u << 3)
#define IO_BANK0_CTRL(p)     *((volatile UINT32 *)(CHIP_IO_BANK0 + 0x04 + 8 * (p)))
#ifdef RP2350
   #define RESETS_NEEDED     (RESETS_UART0_BIT | RESETS_IO_BANK0_BIT | CHIP_RESET_PADS)
#else
   #define RESETS_NEEDED     (RESETS_UART0_BIT | RESETS_IO_BANK0_BIT)
#endif
#define FUNCSEL_UART         2
#define FUNCSEL_SIO          5

#define SIO_CPUID            *((volatile UINT32 *)(0xD0000000 + 0x00))
#define ASK_PINS             0x05
#define ASK_SLOTS            0x06
#define FRAME_START          0x1E
#define FRAME_END            0x1F
#define ASK_TRACE            0x0E
#define ASK_NO_TRACE         0x0F
#define EVENT                0x1C        /* and 3 bytes: 3 bits kind, 2 period, 19 time;
                                         ** kind 7, an event's instance, has its start or
                                         ** its end where the others have their period */
#define EVENT_TICK           3
#define EVENT_LINE           4
#define EVENT_LINE_END       5
#define EVENT_LOST           6
#define EVENTS               256         /* a power of 2 */
#define EVENTS_A_TICK        7           /* of 4 bytes, in the 32 of the empty FIFO: room
                                         ** for the byte Send has just found room for */
#define CLOCK_EVERY          50000       /* us between two clocks for the page */
#define SHARE_EVERY          5000        /* us between two shares of the events */
#define TRACE_ASKED          5000000     /* us a page's asking holds */
#define PINS_EVERY           10000       /* us at least between two reports of the pins */
#define EVENTS_A_MS_USB      16
#define FR_TXFE              (1u << 7)
#define SIO_GPIO_IN          *((volatile UINT32 *)(0xD0000000 + 0x04))
#define SIO_GPIO_OUT_SET     *((volatile UINT32 *)(0xD0000000 + CHIP_GPIO_OUT_SET))
#define SIO_GPIO_OUT_CLR     *((volatile UINT32 *)(0xD0000000 + CHIP_GPIO_OUT_CLR))
#define SIO_GPIO_OUT_XOR     *((volatile UINT32 *)(0xD0000000 + CHIP_GPIO_OUT_XOR))
#define SIO_GPIO_OE          *((volatile UINT32 *)(0xD0000000 + CHIP_GPIO_OE))
#define SIO_GPIO_OE_SET      *((volatile UINT32 *)(0xD0000000 + CHIP_GPIO_OE_SET))
#define SIO_GPIO_OE_CLR      *((volatile UINT32 *)(0xD0000000 + CHIP_GPIO_OE_CLR))
#define TIMER_TIMERAWL       *((volatile UINT32 *)(CHIP_TIMER + 0x28))
#define TIMER_ALARM3         *((volatile UINT32 *)(CHIP_TIMER + 0x1C))
#define TIMER_INTR           *((volatile UINT32 *)CHIP_TIMER_INTR)
#define TIMER_INTE_SET       *((volatile UINT32 *)(CHIP_TIMER_INTE + 0x2000))
#define ALARM3_BIT           (1u << 3)
#define TIMER_IRQ_3          3
#define NVIC_ISER            *((volatile UINT32 *)0xE000E100)
#define VTOR                 *((volatile UINT32 *)0xE000ED08)
#define TICK                 1000        /* us between two of core 1's interrupts */
#define BREAK_CHAR           0x03        /* Ctrl-C */
#define BOOT_WAIT            2000000     /* us for a Ctrl-C to skip BOOT */

#define CLK_PERI_HZ          12000000u   /* as OSInitializeSystemClocks leaves it */
#define BAUD_RATE            115200u

/* GP0 and GP1 are the console's; GP23 to GP25 and GP29 the Pico W's wireless chip. */
#define FREE_PINS            0x1C7FFFFCu

#ifdef RP2350
   /* A pad of the RP2350 stays isolated from its pin until this is cleared, and reads
   ** nothing until its input is on (pico-sdk, gpio_set_function). */
   #define PADS_GPIO_SET(p)  *((volatile UINT32 *)(CHIP_PADS_BANK0 + 0x2000 + 0x04 + 4 * (p)))
   #define PADS_GPIO_CLR(p)  *((volatile UINT32 *)(CHIP_PADS_BANK0 + 0x3000 + 0x04 + 4 * (p)))
   #define PAD_INPUT_ON      (1u << 6)
   #define PAD_ISOLATED      (1u << 8)
   #define PAD_OPEN(p)       (PADS_GPIO_SET(p) = PAD_INPUT_ON, PADS_GPIO_CLR(p) = PAD_ISOLATED)
#else
   #define PAD_OPEN(p)       ((void)0)
#endif

#define RING                 256         /* a power of 2 */
#define INPUT                256         /* a power of 2 */

/* All of it outlives a restart of core 0, which clears its .bss under core 1. */
static volatile UINT8 Ring[RING] FORTH_KEEP;
static volatile UINT32 RingHead FORTH_KEEP, RingTail FORTH_KEEP;   /* core 0's, core 1's */
static volatile UINT32 Dropped FORTH_KEEP;
static char Line[FORTH_LINE] FORTH_KEEP;
/* What core 1's interrupt received, and saw; its vector table. */
static volatile UINT8 Input[INPUT] FORTH_KEEP;
static volatile UINT32 InputHead FORTH_KEEP, InputTail FORTH_KEEP;
/* The Ctrl-Cs typed: Breaks of them in the ring, Break not yet taken by a word, the
** latest of those in the ring; Break <= Breaks. */
static volatile UINT32 Break FORTH_KEEP, Breaks FORTH_KEEP;
static volatile UINT32 Restarted[RESTART_FAILED + 1] FORTH_KEEP;   /* each outcome, counted */
static UINT32 Core1Table[CHIP_VECTORS] FORTH_KEEP __attribute__((aligned(CHIP_VECTORS_ALIGN)));

extern volatile uint32_t Overruns;

#ifdef SCRIPT
   /* make SCRIPT=file: core 1 types the file's lines at start, and keeps what the console
   ** prints in Log as well, for a probe to read with no UART wired (tools/smoke_board.sh). */
   volatile char Log[8192] FORTH_KEEP;
   volatile UINT32 LogLength FORTH_KEEP, ScriptDone FORTH_KEEP;
   static const char Script[] = {
      #include "script.inc"
      0
   };
#endif

/* The trace: core 0's tasks write each event, core 1 sends it, in its interrupt into an
** empty FIFO, or between the console's bytes if they keep it full. One full, the event is
** lost and the place told: core 0 never waits. A page asks again each second, or it went
** away, and a terminal must not get this. */
volatile uint32_t TraceOn FORTH_KEEP;
static volatile uint32_t Events[EVENTS] FORTH_KEEP;
static volatile uint32_t EventHead FORTH_KEEP, EventTail FORTH_KEEP, EventLost FORTH_KEEP;
static volatile uint32_t TraceAsked FORTH_KEEP, LastClock FORTH_KEEP, LastShare FORTH_KEEP;
static int TraceAskedNow FORTH_KEEP;   /* ASK_TRACE heard in this tick of core 1's interrupt */
static volatile int WasActive FORTH_KEEP;
static volatile int Sending FORTH_KEEP;   /* an event under way: the interrupt holds off */

static uint32_t Event(uint32_t kind, uint32_t period)
{
  return kind << 21 | period << 19 | (TIMER_TIMERAWL & 0x7FFFF);
} /* end of Event */

/* Masked: tasks of shorter periods preempt this one, and write it too. */
void TraceNote(uint32_t kind, uint32_t period)
{
  uint32_t mask = ForthMask(), head = EventHead;
  if (EventLost && head - EventTail < EVENTS) {
     Events[head % EVENTS] = Event(TRACE_LOST,0);
     head += 1;
     EventLost = 0;
  }
  if (head - EventTail >= EVENTS)
     EventLost = 1;
  else {
     Events[head % EVENTS] = Event(kind,period);
     head += 1;
  }
  ForthBarrier();
  EventHead = head;
  ForthUnmask(mask);
} /* end of TraceNote */

/* Linked: Whether a program holds the console over Bluetooth. A program on the USB comes
** first: anyone nearby can connect over Bluetooth, with no pairing. */
static int Linked(void)
{
  return LinkActive() && !UsbActive();
} /* end of Linked */

/* Ignored: Drops what comes over Bluetooth while a program holds the USB. */
static void Ignored(char c)
{
  (void)c;
} /* end of Ignored */

static void SendByte(char c)
{
  #ifdef SCRIPT
     if (LogLength < sizeof Log)
        Log[LogLength++] = c;
  #endif
  if (Linked()) {   /* a program connected over Bluetooth */
     LinkSend(c);
     return;
  }
  if (UsbActive()) {   /* a program has it open */
     UsbSend(c);
     return;
  }
  while (UART_FR & FR_TXFF);
  UART_DR = (UINT8)c;
} /* end of SendByte */

static void SendEvent(uint32_t event)
{
  SendByte(EVENT);
  SendByte((char)(event >> 16));
  SendByte((char)(event >> 8));
  SendByte((char)event);
} /* end of SendEvent */

/* TraceRoom: The events that fit now, none of them waiting: in the empty FIFO, or the
** USB's ring, of which each ms sends 64 bytes. */
static UINT32 TraceRoom(void)
{
  if (Linked()) {
     UINT32 room = LinkRoom() / 4;
     return room < EVENTS_A_MS_USB ? room : EVENTS_A_MS_USB;
  }
  if (UsbActive()) {
     UINT32 room = UsbRoom() / 4;
     return room < EVENTS_A_MS_USB ? room : EVENTS_A_MS_USB;
  }
  return (UART_FR & FR_TXFE) != 0 ? EVENTS_A_TICK : 0;
} /* end of TraceRoom */

/* SendEvents: As many as fit, or the page's clock if it is time, whatever the tasks do.
** Only where the bytes wait for no one, or Sending keeps the interrupt out. */
static void SendEvents(UINT32 room)
{
  UINT32 tail = EventTail, sent = 0, now = TIMER_TIMERAWL;
  if (now - TraceAsked > TRACE_ASKED) {
     TraceOn = 0;
     return;
  }
  if (room == 0)
     return;
  /* Only behind the events: times must not go back, the page reads each from the last. */
  if (tail == EventHead && now - LastClock >= CLOCK_EVERY) {
     LastClock = now;
     SendEvent(Event(EVENT_TICK,0));
     return;
  }
  for (; sent < room && tail != EventHead; sent += 1, tail += 1) {
     ForthBarrier();
     SendEvent(Events[tail % EVENTS]);
     ForthBarrier();
     EventTail = tail + 1;
  }
} /* end of SendEvents */

/* SendTrace: In core 1's interrupt. */
static void SendTrace(void)
{
  if (TraceOn && !Sending)
     SendEvents(TraceRoom());
} /* end of SendTrace */

/* TraceHeard: In core 1's interrupt, a page's asking, which a line that runs must not
** hold up: the ring from now on, what it held is old. */
static void TraceHeard(char c)
{
  if (c == ASK_TRACE) {
     if (!TraceOn) {
        EventTail = EventHead;
        EventLost = 1;   /* what ran before this may not have ended */
     }
     TraceAsked = TIMER_TIMERAWL;
     TraceAskedNow = 1;
     TraceOn = 1;
  }
  else
     TraceOn = 0;
} /* end of TraceHeard */

/* TraceLine: The start or end of a line, on core 1 outside its interrupt. */
static void TraceLine(uint32_t kind)
{
  if (!TraceOn || (Linked() && LinkRoom() < 4) || (!Linked() && UsbActive() && UsbRoom() < 4))
     return;
  Sending = 1;
  SendEvent(Event(kind,0));
  Sending = 0;
} /* end of TraceLine */

static void Send(char c)
{
  /* Bytes that keep the FIFO full would hold the events back: their share. */
  if (TraceOn && TIMER_TIMERAWL - LastShare >= SHARE_EVERY) {
     LastShare = TIMER_TIMERAWL;
     Sending = 1;
     SendEvents(UsbActive() || Linked() ? TraceRoom() : EVENTS_A_TICK);   /* UART0's may wait, here */
     Sending = 0;
  }
  SendByte(c);
} /* end of Send */

/* Drain: What the slots printed, sent, and the restarts of core 0 the interrupt saw. */
static void Drain(void)
{
  static const char *const Said[] = {"", "\n[core 0 restarted]\n",
                                     "\n[core 0 restarted, hard]\n",
                                     "\n[core 0 did not restart]\n"};
  UINT32 tail, head, primask;
  UINT32 seen;
  int i;
  for (i = RESTART_SOFT; i <= RESTART_FAILED; i += 1) {
     __asm volatile ("mrs %0, primask\n cpsid i" : "=r" (primask) :: "memory");
     seen = Restarted[i];
     Restarted[i] = 0;
     __asm volatile ("msr primask, %0" :: "r" (primask) : "memory");
     while (seen-- > 0)
        ForthPrintText(Said[i]);
  }
  /* As far as the ring held at the start: a slot that prints faster than the UART sends
  ** would otherwise hold the console here (a review, 2026-10-24). */
  tail = RingTail;
  head = RingHead;
  while (tail != head) {
     ForthBarrier();
     if (Ring[tail % RING] == '\n')
        Send('\r');
     Send((char)Ring[tail % RING]);
     tail += 1;
     ForthBarrier();
     RingTail = tail;
  }
} /* end of Drain */

/* Frame: Sends the pins or the pool between FRAME_START and FRAME_END, apart from the
** text. A program asks for them with a byte of its own. TellPins also sends the pins
** unasked. In a terminal, Ctrl-E and Ctrl-F print them. A frame never comes while a line
** runs: the console answers between lines. */
static UINT32 PinsTold FORTH_KEEP, PinsToldAt FORTH_KEEP;

static void Frame(char c)
{
  UINT32 pins;
  Send(FRAME_START);
  if (c == ASK_PINS) {
     ForthEmit('p');
     ForthEmit(' ');
     /* The outputs alone: an input nothing drives reads anything. */
     pins = SIO_GPIO_IN & SIO_GPIO_OE;
     PinsTold = pins & FREE_PINS;
     PinsToldAt = TIMER_TIMERAWL;
     ForthPrintNumber((Cell)pins);
  }
  else {
     ForthEmit('s');
     ForthEmit(' ');
     SlotsReport();
  }
  Send(FRAME_END);
} /* end of Frame */

/* TellPins: Between lines, sends the free pins to a page over Bluetooth as soon as they
** change. When the page asked for them, they followed its requests, which came up to
** 15 ms early or late. That was enough to make a pin that blinks every 100 ms blink
** unevenly on the page. Only the free pins count: the radio's own pins change all the
** time. TellPins sends only with room for the frame and for one ms of the trace. A
** dropped frame would leave its pins marked as told, and the page never asks for them. */
static void TellPins(void)
{
  if (TraceOn && Linked() && LinkRoom() >= 32 + 4 * EVENTS_A_MS_USB &&
      (SIO_GPIO_IN & SIO_GPIO_OE & FREE_PINS) != PinsTold &&
      TIMER_TIMERAWL - PinsToldAt >= PINS_EVERY)
     Frame(ASK_PINS);
} /* end of TellPins */

#ifdef PICO_W
/* TellRadio: Between lines, tells once that the radio failed after the start, in core 1's
** interrupt. The console goes on without Bluetooth. */
static int RadioTold;

static void TellRadio(void)
{
  if (RadioFailed != NULL && !RadioTold) {
     RadioTold = 1;
     ForthPrintText("bluetooth failed, ");
     ForthPrintText(RadioFailed);
     ForthPrintText("\n");
  }
} /* end of TellRadio */
#else
#define TellRadio() ((void)0)
#endif

/* Received: Takes a byte from UART0, the USB or Bluetooth, in core 1's interrupt. */
static void Received(char c)
{
  UINT32 head;
  if (c == ASK_TRACE || c == ASK_NO_TRACE) {
     TraceHeard(c);
     return;
  }
  /* A Ctrl-C into the ring too: the break holds for what runs until the console
  ** meets it there, which then clears it, before the lines that follow; one that
  ** comes with the end of a line before it, in the same tick, is for that line's word
  ** (a review, 2026-10-24). The ring full, it takes the place of the last byte, and
  ** the line that byte ended, if it did, is lost with it: a break the console never
  ** met would stop a line typed long after. */
  head = InputHead;
  if (c == BREAK_CHAR) {
     if (head - InputTail >= INPUT && Input[(head - 1) % INPUT] == BREAK_CHAR) {
        if (Break == 0)   /* in its place, untaken */
           Break = 1;
        return;
     }
     if (head - InputTail >= INPUT)
        head -= 1, InputHead = head;
     Break += 1;
     Breaks += 1;
  }
  if (head - InputTail < INPUT) {   /* full, the byte is lost: a line typed too fast */
     Input[head % INPUT] = (UINT8)c;
     InputHead = head + 1;
  }
} /* end of Received */

/* Tick: Core 1's interrupt, on alarm 3. It watches core 0 and takes what UART0, the USB
** and Bluetooth received. */
static void Tick(void)
{
  int restart;
  TIMER_INTR = ALARM3_BIT;
  TIMER_ALARM3 = TIMER_TIMERAWL + TICK;
  if ((restart = Watch()) != 0)
     Restarted[restart] += 1;
  SendTrace();
  UsbPoll(Received);
  LinkPoll(Linked() ? Received : Ignored);   /* input is read where the output goes */
  if (UsbActive() && LinkActive())   /* USB first: the Bluetooth page is dropped, not ignored */
     LinkDrop();
  /* A port opened or closed, so its program may be gone. The trace is only for a program
  ** that asks. A program that asked in this tick, as its port opened, counts. That can
  ** only be the USB's program: Bluetooth's input waits for the next tick. The trace never
  ** stays on for UART0. */
  if ((UsbActive() | Linked() << 1) != WasActive) {
     WasActive = UsbActive() | Linked() << 1;
     if (!TraceAskedNow || WasActive == 0)   /* UART0's terminal never asks for it */
        TraceOn = 0;
     else {   /* the new program asked: the old program's leftover trace is not for it */
        EventTail = EventHead;
        EventLost = 1;
     }
  }
  while ((UART_FR & FR_RXFE) == 0)
     Received((char)UART_DR);
  TraceAskedNow = 0;
} /* end of Tick */

/* ForthMemory: The chip's map (RP2040 datasheet 2.2, RP2350 datasheet 2.2): the ROM and the flash through the XIP
** read only, the SRAM but the guard of core 0's stack, the peripherals of APB and
** AHB-Lite, the SIO and the core's System Control Space, which takes words alone (a byte
** read there gave 0, on the board, 2026-10-24); past what each holds, or into the XIP's
** flash with no image of it, an access faults. */
int ForthMemory(uintptr_t address, size_t size, int write)
{
  static const struct { uintptr_t Start, End; int Write, Words; } Map[] = {
     #ifdef RP2350
        {0x00000000, 0x00008000, 0, 0},   /* ROM */
        {0x10000000, 0x11000000, 0, 0},   /* XIP, the flash */
        {0x20000000, 0x20082000, 1, 0},   /* SRAM */
        {0x40000000, 0x40180000, 1, 0},   /* APB */
        {0x50000000, 0x50700000, 1, 0},   /* AHB */
     #else
        {0x00000000, 0x00004000, 0, 0},   /* ROM */
        {0x10000000, 0x11000000, 0, 0},   /* XIP, the flash */
        {0x20000000, 0x20042000, 1, 0},   /* SRAM */
        {0x40000000, 0x40070000, 1, 0},   /* APB */
        {0x50000000, 0x50400000, 1, 0},   /* AHB-Lite */
     #endif
     {0xD0000000, 0xD0000180, 1, 0},   /* SIO */
     {0xE000E000, 0xE000F000, 1, 1}};  /* the core's own, its SCS: words alone */
  size_t i;
  extern volatile int Storing;
  /* The XIP while a save writes the flash (store.c). */
  if (Storing && address < 0x11000000 && address + size > 0x10000000)
     return 0;
  /* The guard at the bottom of core 0's stack, which its MPU forbids. The RP2350 has none:
  ** its core checks the stack against MSPLIM. */
  #ifndef RP2350
  {
     extern UINT32 _OSStackGuard, _OSStackGuardEnd;
     if (address < (uintptr_t)&_OSStackGuardEnd &&
         (address >= (uintptr_t)&_OSStackGuard || size > (uintptr_t)&_OSStackGuard - address))
        return 0;
  }
  #endif
  for (i = 0; i < sizeof Map / sizeof Map[0]; i += 1)
     if (address >= Map[i].Start && address <= Map[i].End && size <= Map[i].End - address)
        return (!write || Map[i].Write) && (!Map[i].Words || size == 4);
  return 0;
} /* end of ForthMemory */

/* Take: The next byte of the ring, which is not empty. A Ctrl-C met there not taken by a
** word, the earliest are those taken, has its break dropped with it, at once: the others
** stand for the lines before them (two reviews, 2026-10-24). */
static char Take(void)
{
  UINT32 primask;
  char c;
  __asm volatile ("mrs %0, primask\n cpsid i" : "=r" (primask) :: "memory");
  c = (char)Input[InputTail % INPUT];
  InputTail += 1;
  if (c == BREAK_CHAR) {
     if (Breaks <= Break)
        Break -= 1;
     Breaks -= 1;
  }
  __asm volatile ("msr primask, %0" :: "r" (primask) : "memory");
  return c;
} /* end of Take */

int ForthBreak(void)
{
  UINT32 primask;
  int asked;
  __asm volatile ("mrs %0, primask\n cpsid i" : "=r" (primask) :: "memory");
  asked = Break > 0;
  if (asked)
     Break -= 1;
  __asm volatile ("msr primask, %0" :: "r" (primask) : "memory");
  return asked;
} /* end of ForthBreak */

void ForthEmit(char c)
{
  UINT32 primask, head;
  if (SIO_CPUID != 0) {
     if (c == '\n')
        Send('\r');
     Send(c);
     return;
  }
  __asm volatile ("mrs %0, primask\n cpsid i" : "=r" (primask) :: "memory");
  head = RingHead;
  if (head - RingTail < RING) {
     Ring[head % RING] = (UINT8)c;
     ForthBarrier();
     RingHead = head + 1;
  }
  else
     Dropped += 1;
  __asm volatile ("msr primask, %0" :: "r" (primask) : "memory");
} /* end of ForthEmit */

uint32_t ForthNow(void)
{
  return TIMER_TIMERAWL;
} /* end of ForthNow */

void ForthBarrier(void)
{
  __asm volatile ("dmb" ::: "memory");
} /* end of ForthBarrier */

uint32_t ForthMask(void)
{
  uint32_t primask;
  __asm volatile ("mrs %0, primask\n cpsid i" : "=r" (primask) :: "memory");
  return primask;
} /* end of ForthMask */

void ForthUnmask(uint32_t mask)
{
  __asm volatile ("msr primask, %0" :: "r" (mask) : "memory");
} /* end of ForthUnmask */


/* ---- The words of the board. Pins are given as masks: 1 15 lshift is GP15. */

static UINT32 Pins(Context *c)
{
  return (UINT32)FORTH_POP(c) & FREE_PINS;
} /* end of Pins */

/* OUTPUT ( mask -- ): The pins driven by the SIO, outputs. */
static void POutput(Context *c, const Word *w)
{
  UINT32 mask, p;
  (void)w;
  FORTH_NEED(c,1);
  mask = Pins(c);
  for (p = 0; p < 30; p += 1)
     if (mask & (1u << p))
        IO_BANK0_CTRL(p) = FUNCSEL_SIO;
  SIO_GPIO_OE_SET = mask;
} /* end of POutput */

static void PHigh(Context *c, const Word *w) { (void)w; FORTH_NEED(c,1); SIO_GPIO_OUT_SET = Pins(c); }
static void PLow(Context *c, const Word *w) { (void)w; FORTH_NEED(c,1); SIO_GPIO_OUT_CLR = Pins(c); }
static void PToggle(Context *c, const Word *w) { (void)w; FORTH_NEED(c,1); SIO_GPIO_OUT_XOR = Pins(c); }

void ForthEdges(uint32_t *rises, uint32_t *falls)
{
  UINT32 rose = 0, fell = 0, n, p;
  for (n = 0; n < 4; n += 1) {
     UINT32 up = *rises & FREE_PINS & (0xFFu << (8 * n));
     UINT32 down = *falls & FREE_PINS & (0xFFu << (8 * n)), seen, taken = 0;
     if ((up | down) == 0)
        continue;
     seen = GPIO_INTR(n);
     for (p = 0; p < 8; p += 1) {
        UINT32 pin = 1u << (8 * n + p);
        if ((up & pin) && (seen & (GPIO_ROSE << (4 * p)))) {
           rose |= pin;
           taken |= GPIO_ROSE << (4 * p);
        }
        if ((down & pin) && (seen & (GPIO_FELL << (4 * p)))) {
           fell |= pin;
           taken |= GPIO_FELL << (4 * p);
        }
     }
     if (taken != 0)
        GPIO_INTR(n) = taken;   /* those alone: the other core may take others */
  }
  *rises = rose;
  *falls = fell;
} /* end of ForthEdges */

static void PPins(Context *c, const Word *w)
{
  (void)w;
  FORTH_ROOM(c,1);
  FORTH_PUSH(c,SIO_GPIO_IN);
} /* end of PPins */

/* OVERRUNS ( -- n ), DROPPED ( -- n ): The overruns of the slots' tasks, the bytes
** the slots printed that the ring had no room for. */
static void POverruns(Context *c, const Word *w)
{
  (void)w;
  FORTH_ROOM(c,1);
  FORTH_PUSH(c,Overruns);
} /* end of POverruns */

/* RESTARTS ( -- soft hard ): The restarts of core 0 that brought its beat back. STARTS
** ( -- n ): core 0's starts, the first included: one more than the restarts, unless one
** came that the watch did not ask for. */
static void PRestarts(Context *c, const Word *w)
{
  (void)w;
  FORTH_ROOM(c,2);
  FORTH_PUSH(c,SoftRestarts);
  FORTH_PUSH(c,HardRestarts);
} /* end of PRestarts */

static void PStarts(Context *c, const Word *w)
{
  (void)w;
  FORTH_ROOM(c,1);
  FORTH_PUSH(c,Starts);
} /* end of PStarts */

static void PDropped(Context *c, const Word *w)
{
  (void)w;
  FORTH_ROOM(c,1);
  FORTH_PUSH(c,Dropped);
} /* end of PDropped */

/* MS ( n -- ): Waits n milliseconds, at the console alone, sending what the slots print
** meanwhile: a slot that waited would hold its task. */
static void PMs(Context *c, const Word *w)
{
  UINT32 start = TIMER_TIMERAWL, wait;
  (void)w;
  if (!ForthOnConsole(c)) {
     c->Error = FORTH_ARGUMENT;
     return;
  }
  FORTH_NEED(c,1);
  if (FORTH_TOP(c) < 0 || FORTH_TOP(c) > 3600000) {   /* an hour at most */
     c->Error = FORTH_ARGUMENT;
     return;
  }
  wait = (UINT32)FORTH_POP(c) * 1000;
  while (TIMER_TIMERAWL - start < wait)
     if (ForthBreak()) {
        c->Error = FORTH_BREAK;
        return;
     }
     else
        Drain();
} /* end of PMs */

/* FAULT ( -- ): An undefined instruction, a HardFault on the core that runs it: what the
** restart of core 0 is tried with, @ and ! no longer faulting. */
static void PFault(Context *c, const Word *w)
{
  (void)c; (void)w;
  __asm volatile ("udf #0");
} /* end of PFault */

/* SPEND ( us -- ): Keeps the processor busy that long, for what the tour shows: of its own
** time in a slot, so cut at its budget and preempted, as the web page's. */
static void PSpend(Context *c, const Word *w)
{
  UINT32 start = TIMER_TIMERAWL, wait, from;
  (void)w;
  FORTH_NEED(c,1);
  if (FORTH_TOP(c) < 0 || FORTH_TOP(c) > 1000000) {
     c->Error = FORTH_ARGUMENT;
     return;
  }
  wait = (UINT32)FORTH_POP(c);
  /* Excluded means nothing at the console: on the Pico it is whatever the SRAM held. */
  if (ForthOnConsole(c)) {
     while (TIMER_TIMERAWL - start < wait)
        if (ForthBreak()) {
           c->Error = FORTH_BREAK;
           return;
        }
     return;
  }
  from = ForthOwnTime(c->Start,c->Excluded);
  while (ForthOwnTime(c->Start,c->Excluded) - from < wait)
     if (c->Budget != 0 && ForthOwnTime(c->Start,c->Excluded) > c->Budget) {
        c->Error = FORTH_BUDGET;
        return;
     }
} /* end of PSpend */

void ForthPlatformWords(void)
{
  ForthAddWord("fault",PFault,0);
  ForthAddWord("output",POutput,0);
  ForthAddWord("high",PHigh,0);
  ForthAddWord("low",PLow,0);
  ForthAddWord("toggle",PToggle,0);
  ForthAddWord("pins",PPins,0);
  ForthAddWord("overruns",POverruns,0);
  ForthAddWord("dropped",PDropped,0);
  ForthAddWord("ms",PMs,0);
  ForthAddWord("spend",PSpend,0);
  ForthAddWord("restarts",PRestarts,0);
  ForthAddWord("starts",PStarts,0);
  SlotsWords();
} /* end of ForthPlatformWords */


/* ---- The console. */

static void InitUART(void)
{
  UINT32 divisor, p;
  /* Through the atomic clear alias, as Escapement's driver: core 0 may release other
  ** blocks meanwhile. */
  RESETS_CLR = RESETS_NEEDED;
  while ((RESETS_RESET_DONE & RESETS_NEEDED) != RESETS_NEEDED);
  IO_BANK0_CTRL(0) = FUNCSEL_UART;
  IO_BANK0_CTRL(1) = FUNCSEL_UART;
  for (p = 0; p < 30; p += 1)   /* so that PINS reads them all, as on the RP2040 */
     PAD_OPEN(p);
  divisor = (8 * CLK_PERI_HZ / BAUD_RATE + 1) / 2;   /* in 64ths, rounded */
  UART_IBRD = divisor >> 6;
  UART_FBRD = divisor & 0x3F;
  UART_LCR_H = LCR_H_WLEN_8 | LCR_H_FEN;
  UART_CR = CR_UARTEN | CR_TXE | CR_RXE;
} /* end of InitUART */

/* StartTick: Core 1's interrupt set going, from its own vector table, in RAM. */
static void StartTick(void)
{
  extern void (* const CortexMxVectorTable[])(void);
  int i;
  for (i = 0; i < CHIP_VECTORS; i += 1)
     Core1Table[i] = (UINT32)CortexMxVectorTable[i];
  Core1Table[16 + TIMER_IRQ_3] = (UINT32)Tick;
  VTOR = (UINT32)Core1Table;
  TIMER_INTR = ALARM3_BIT;
  TIMER_ALARM3 = TIMER_TIMERAWL + TICK;
  TIMER_INTE_SET = ALARM3_BIT;
  NVIC_ISER = 1u << TIMER_IRQ_3;
  __asm volatile ("cpsie i" ::: "memory");
} /* end of StartTick */

void ConsoleInit(void)
{
  RingHead = RingTail = Dropped = 0;
  UsbInit();
  /* Loading over SWD resets nothing: a firmware in the flash may have left pins driven. */
  SIO_GPIO_OE_CLR = 0xFFFFFFFF;
  SIO_GPIO_OUT_CLR = 0xFFFFFFFF;
  TraceOn = EventHead = EventTail = EventLost = 0;
  TraceAsked = LastClock = LastShare = 0;
  TraceAskedNow = 0;
  Sending = WasActive = 0;
  PinsTold = PinsToldAt = 0;
  InputHead = InputTail = 0;
  Break = 0;
  Breaks = 0;
  Restarted[RESTART_SOFT] = Restarted[RESTART_HARD] = Restarted[RESTART_FAILED] = 0;
  #ifdef SCRIPT
     LogLength = ScriptDone = 0;
  #endif
} /* end of ConsoleInit */

void Console(void)
{
  char *line = Line;
  UINT32 length = 0;
  char last = 0;
  WatchInit();
  InitUART();
  StartTick();
  ForthPrintText("\nEscapement Forth\n");
  #ifdef PICO_W
     {
        UINT32 start = TIMER_TIMERAWL;
        int failed = RadioStart(), k;
        if (failed == 0 && RadioFailed != NULL)   /* the driver gave up, and went on */
           failed = -1;
        if (failed == 0) {
           ForthPrintText("radio up in ");
           ForthPrintNumber((Cell)((TIMER_TIMERAWL - start) / 1000));
           ForthPrintText(" ms\n");
           if (LinkStart() != 0 || RadioFailed != NULL) {
              ForthPrintText("bluetooth failed");
              if (RadioFailed != NULL) {
                 ForthPrintText(", ");
                 ForthPrintText(RadioFailed);
              }
              ForthPrintText("\n");
           }
        }
        else {
           ForthPrintText("radio failed ");
           ForthPrintNumber((Cell)failed);
           if (RadioFailed != NULL) {
              ForthPrintText(", ");
              ForthPrintText(RadioFailed);
           }
           ForthPrintText("\nline ");
           ForthPrintNumber(RadioLine);
           ForthPrintText("\n");
           for (k = 0; k < RadioSaidCount && k < RADIO_SAID; k += 1)
              ForthPrintText(RadioSaid[k]);
        }
        RadioTold = RadioFailed != NULL;   /* told above */
     }
  #endif
  /* A word BOOT, saved, runs at a cold start, unless a Ctrl-C comes within BOOT_WAIT: one
  ** that faults core 1 would hold it at every start. */
  if (ForthFind("boot",4) != NULL) {
     UINT32 start = TIMER_TIMERAWL, mask;
     int skipped = 0;
     ForthPrintText("boot, Ctrl-C to skip\n");
     while (!skipped && TIMER_TIMERAWL - start < BOOT_WAIT)
        skipped = ForthBreak();
     mask = ForthMask();   /* what was typed meanwhile dropped, the interrupt held */
     InputTail = InputHead;
     Breaks = 0;
     Break = 0;
     ForthUnmask(mask);
     if (!skipped) {
        Send(' ');
        ForthInterpret("boot");
     }
  }
  #ifdef SCRIPT
     {
        const char *p = Script;
        while (*p != 0) {
           for (length = 0; *p != 0 && *p != '\n' && length < FORTH_LINE - 1; length += 1)
              line[length] = *p++;
           if (*p == '\n')
              p += 1;
           line[length] = 0;
           ForthPrintText(line);
           Send(' ');
           ForthInterpret(line);
           Drain();
        }
        length = 0;
        ScriptDone = 1;
     }
  #endif
  while (TRUE) {
     char c;
     /* All that came, between two sends of what the slots printed, which a slot that
     ** prints fast makes 22 ms each: a byte between, and a pasted line overflowed the
     ** ring (a review, 2026-10-24). */
     if (InputTail == InputHead) {
        Drain();
        if (length == 0) {   /* between lines, not within one that comes in pieces */
           TellPins();
           TellRadio();
        }
        continue;
     }
     c = Take();
     if (c == '\n' && last == '\r') {   /* the second half of CR LF */
        last = 0;
        continue;
     }
     if (c == BREAK_CHAR) {   /* for the word before, done, or none, and the line typed */
        if (length > 0)
           ForthPrintText(" ^C\n");
        length = 0;
        last = 0;
        continue;
     }
     if (c == ASK_PINS || c == ASK_SLOTS) {
        Frame(c);
        continue;
     }
     last = c;
     if (c == '\r' || c == '\n') {
        line[length] = 0;
        Send(' ');
        TraceLine(EVENT_LINE);
        ForthInterpret(line);
        TraceLine(EVENT_LINE_END);
        Drain();
        length = 0;
     }
     else if (c == 0x08 || c == 0x7F) {
        if (length > 0) {
           length -= 1;
           ForthPrintText("\b \b");
        }
     }
     else if (length < FORTH_LINE - 1 && c >= ' ') {
        line[length++] = c;
        Send(c);
     }
  }
} /* end of Console */
