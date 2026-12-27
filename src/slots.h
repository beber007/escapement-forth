/* Copyright (c) 2026 Bertrand Hurst. All rights reserved.
** Escapement Forth - a Forth console beside the Escapement real-time OS.
** Distributed under the terms of LICENSE at the root of this repository.
*/
/* File slots.h: The pool of slots: periodic tasks of the kernel, created before it
** starts, to which the console binds words while it runs.
**
** The kernel, as built for this pool, admits no task once it runs; the pool does
** instead. Each period of the pool is one task, released whether a word is bound to it
** or not, and holds a few entries.
** A word bound with EVERY is on trial: it runs, its time is measured, and nothing is
** promised. PROMOTE admits it, with a worst case drawn from what was measured, if the
** promoted words, the pool itself and, once a word is bound to an event, the share of
** the events (EVENT_SHARE), with the look at their pins if they have any, then fit
** under SLOT_BOUND of the processor. Each run has a budget, its worst case, a tenth of
** its period on trial or EVENT_BUDGET on an event, which the Forth checks at NEXT: past
** it the run is cut and counted, and the word runs again at its next release or signal.
** EVERY, PROMOTE, EVENT, ON-RISE and ON-FALL refuse what would take the budgets of all
** the words, the pool and the events past SLOT_ALL, for a word on trial not to delay a
** promoted one past its deadline. The kernel, as built here, enforces none: what the
** check does not reach, a word of C, delays the tasks of later deadlines all the same.
**
** The console's core alone binds, promotes and stops, through a sequence counter; the
** kernel's core alone writes what it measures. A word that fails, its stack empty or
** full, is stopped there and its error kept.
*/

#ifndef SLOTS_H
#define SLOTS_H

#include "forth.h"

#define SLOT_PERIODS     4
#define SLOT_ENTRIES     4                         /* entries of each period */
#define SLOTS            (SLOT_PERIODS * SLOT_ENTRIES)
#define SLOT_BOUND       700000                    /* parts per million of the processor */
/* All the budgets and the pool. Not all of the processor: a run passes its budget by up to
** 13 % (slow words on a Pico W, 2026-10-31), 5 % with four trials of 1 ms. */
#define SLOT_ALL         950000
/* us a release of an empty slot takes: 6.6 to 7.3 measured on the Pico before the events.
** They add nothing measurable: a word of 83 ms, preempted by the 1 ms slot, took no longer
** with them than without, one bound and asked for later included (Pico, 2026-12-24).
** The look at the pins of ON-RISE and ON-FALL comes on top, EDGE_COST. */
#define SLOT_COST        8
/* us a look takes, each ms while an event has a pin: on the Pico, 4.4 for one pin and 7.7
** for all, ON-FALL alone and no edge, and 11 more for one pin with an edge each ms, the
** kernel's part of the event's runs included; on the Pico 2, 2.3, 7.0 and 6.3 (2026-12-27).
** All the pins, both edges of each every ms, would take some 23: counted, not measured. */
#define EDGE_COST        25
#define SLOT_MIN_RUNS    10                        /* runs measured before a promotion */

/* With FORTH_EVENTS, words run on an event (#65). Each entry past SLOTS is an event-driven
** task of the kernel, its workload EVENT_PERIOD: the kernel's total bandwidth server
** reserves EVENT_BUDGET in each EVENT_PERIOD for all of them together, by the deadline it
** gives each run. That is a share, not a ceiling: on a processor with nothing earlier to
** do, four events signaled together run one after the other, 2 ms. One task an
** entry, for the kernel starts none again before its last deadline: one task for all would
** have an event wait on another's. The server's deadlines only grow, so no event preempts
** another: one level more of nesting, not one an entry. */
#ifdef FORTH_EVENTS
   #define EVENT_ENTRIES 4
#else
   #define EVENT_ENTRIES 0
#endif
#define EVENT_PERIOD     5000                      /* us */
#define EVENT_BUDGET     500                       /* us a run may take */
#define ENTRIES          (SLOTS + EVENT_ENTRIES)
/* The runs that may preempt one another at once: one a period, and an event's. */
#define SLOT_LEVELS      (SLOT_PERIODS + (EVENT_ENTRIES > 0))

/* The periods of the pool in microseconds, the shortest first. */
extern const uint32_t SlotPeriod[SLOT_PERIODS];

enum { SLOT_FREE = 0, SLOT_TRIAL, SLOT_PROMOTED, SLOT_EVENT };

/* SlotsRun: Runs the words bound to the entries of a period, the promoted ones first.
** Called by that period's task, at each of its instances. Whether a run went past its
** budget. */
int SlotsRun(int period);

#ifdef FORTH_EVENTS
/* EventsRun: Runs the word of an event's entry, 0 to EVENT_ENTRIES - 1, if it was asked
** for. Called by that entry's task, once for each ForthRelease. Whether it went past its
** budget. */
int EventsRun(int event);
#endif

/* SlotsBound: Whether an entry of a period has a word. */
int SlotsBound(int period);

/* SlotsRestarted: Called by the kernel's core when it starts again, the kernel restarted
** with the pool kept: the word that held the core is stopped, its error FORTH_STALLED;
** those it had preempted run again, a period's at its next release, an event's with no
** other signal. */
void SlotsRestarted(void);

/* SlotsWords: Adds EVERY, PROMOTE, STOP and SLOTS to the dictionary, and with FORTH_EVENTS
** EVENT, SIGNAL, AFTER, ON-RISE and ON-FALL, the pool empty. Called by ForthPlatformWords, before the kernel
** runs the slots. */
void SlotsWords(void);

/* SlotsLoad: What the promoted words, the share of the events once a word is bound to one,
** the look at the pins once one has any,
** and the pool take, in parts per million. */
uint32_t SlotsLoad(void);

/* SlotView: An entry as SLOTS shows it: its word, its state and the figures of that
** word, 0 until the kernel's core first runs it; Budget is what a run may take, the
** worst case admitted, on trial a tenth of the period, or an event's EVENT_BUDGET. */
typedef struct {
   const Word *Bound;
   uint8_t State, Error;
   uint32_t Runs, MaxTime, Excess, Wcet, Budget;
} SlotView;

/* SlotsView: Entry n, read on the console's core, for SLOTS and for a platform that
** draws the pool (web/). */
void SlotsView(int n, SlotView *v);

/* SlotsReport: The pool, for a program to read: the load and its bound, then a line for
** each entry bound: its number, state, runs, longest time, runs over budget, worst case
** and budget, its word's name, and the text of its error if it failed. */
void SlotsReport(void);

#endif /* SLOTS_H */
