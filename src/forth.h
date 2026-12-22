/* Copyright (c) 2026 Bertrand Hurst. All rights reserved.
** Escapement Forth - a Forth console beside the Escapement real-time OS.
** Distributed under the terms of LICENSE at the root of this repository.
*/
/* File forth.h: A minimal Forth, indirect threaded, written for the pool of slots.
**
** On the boards, one core interprets and compiles what the console types; the other
** runs the words bound to its slots, from tasks of the kernel. On the web page and on
** the SoC of escapement-core one core does both, the console the kernel's idle task.
** Both run the same inner interpreter, each call with a context of its own, its stacks
** on the caller's: slots preempt one another on the one stack of the kernel. The
** dictionary only grows, so a word, once defined, never changes under a core that runs
** it; only defers do, by one store.
**
** Portable C: built for the boards, for the web page and, for the tests, for the host;
** escapement-core builds it for its SoC. What depends on the platform, the output and
** the clock, it reaches through forth_platform.h.
*/

#ifndef FORTH_H
#define FORTH_H

#include <stdint.h>
#include <stddef.h>

typedef intptr_t Cell;

/* FORTH_KEEP: The section of what must outlive a restart of the kernel's core, which
** clears the rest: the dictionary, the console's state, the pool. The board's build puts
** it in .noinit; nothing there has a value until ForthInit gives it one. */
#ifndef FORTH_KEEP
   #define FORTH_KEEP
#endif

/* FORTH_KEEP_FAR: The same, for what only compiling and FIND read, the names, the PAD
** and the control stack; FORTH_KEEP_WORDS for the dictionary's entries, which NEXT reads
** at each word too, though less than the code. A platform may put either in slower
** memory than FORTH_KEEP, as the SoC of escapement-core its SDRAM. */
#ifndef FORTH_KEEP_FAR
   #define FORTH_KEEP_FAR FORTH_KEEP
#endif
#ifndef FORTH_KEEP_WORDS
   #define FORTH_KEEP_WORDS FORTH_KEEP
#endif

/* The sizes of the dictionary; a platform of less memory may give smaller ones. */
#define FORTH_STACK   16     /* cells of each stack of a context */
#ifndef FORTH_WORDS
   #define FORTH_WORDS 1024  /* words of the dictionary, built in ones included */
#endif
#ifndef FORTH_CODE
   #define FORTH_CODE 16384  /* cells of the code space, colon definitions and data */
#endif
#ifndef FORTH_NAMES
   #define FORTH_NAMES 8192  /* bytes of the names of the words defined at the console */
#endif
#define FORTH_LINE    128    /* bytes of a line of input */
#define FORTH_CATCHES 4      /* CATCHes under way at once in a context */

#define WORD_IMMEDIATE  0x01
#define WORD_HIDDEN     0x02   /* a definition under way, found only once it ends */

/* Why a call stopped, FORTH_OK when its word returned. */
enum {
   FORTH_OK = 0, FORTH_UNDERFLOW, FORTH_OVERFLOW, FORTH_RETURN_OVERFLOW,
   FORTH_DIVISION, FORTH_FULL, FORTH_UNKNOWN, FORTH_COMPILE_ONLY, FORTH_NAME,
   FORTH_CONTROL, FORTH_ARGUMENT, FORTH_STALLED, FORTH_DEFINING, FORTH_BUDGET,
   FORTH_BREAK, FORTH_ADDRESS, FORTH_STORE, FORTH_THROW, FORTH_RETURN_UNDERFLOW,
   FORTH_NAME_LONG, FORTH_PERIOD_FULL, FORTH_PROCESSOR_FULL
};

typedef struct Word Word;
typedef struct Context Context;

struct Word {
   const char *Name;
   uint8_t Length;
   uint8_t Flags;
   void (*Code)(Context *, const Word *);
   Cell *Body;               /* a colon definition's cells, a variable's data */
   volatile Cell Value;      /* a constant's value, the word a defer runs */
};

/* A context's budget: with Budget not 0, ForthExecute stops the word, FORTH_BUDGET, once
** the time since Start less *Excluded passes Budget, checked every FORTH_BUDGET_STEPS
** words; the console's context has none. */
#define FORTH_BUDGET_STEPS  16

struct Context {
   const Cell *IP;           /* the next cell of the definition under way, NULL out */
   int Depth, ReturnDepth, Error;
   uint32_t Budget, Start;   /* us */
   const volatile uint32_t *Excluded;   /* us not the word's, the preemptions */
   Cell Thrown;              /* what THROW gave, with FORTH_THROW */
   int Catches;              /* CATCHes under way, each on the C stack */
   unsigned Steps;           /* words run, CATCH's included, for the checks */
   int Base;                 /* the return stack's depth where ForthExecute began */
   int SavedDepth;           /* of Saved, >R's stack, apart from the returns */
   int SavedBase;            /* and its depth where ForthExecute began */
   Cell Saved[FORTH_STACK];
   Cell Data[FORTH_STACK];
   Cell Return[FORTH_STACK];
};

/* ForthInit: Builds the dictionary of the built in words, the platform's included
** (ForthPlatformWords), then adds what SAVE stored, if the store holds it whole and this
** firmware wrote it. Called once, before any other. */
void ForthInit(void);

/* ForthAddWord: Adds a word of C to the dictionary, for a platform or the slots; FALSE,
** 0, when it is full. */
int ForthAddWord(const char *name, void (*code)(Context *, const Word *), uint8_t flags);

/* ForthInterpret: Interprets or compiles a line of the console, its text ended by a 0,
** and prints " ok" after it, or the error that stopped it. */
void ForthInterpret(const char *line);

/* ForthExecute: Runs a word in a context of the caller's, from a task, the console or
** CATCH, until it returns or fails; returns FORTH_OK or the error. The data stack is left
** as the word left it; the returns and >R's stack as they were before: the word takes
** nothing from them below where it began, though I and J, the word CATCH runs, read the
** loop the CATCH is in. */
int ForthExecute(Context *c, const Word *w);

/* ForthOwnTime: The time since start less *excluded, both read at one instant. */
uint32_t ForthOwnTime(uint32_t start, const volatile uint32_t *excluded);

/* ForthFind: The word of that name, the last defined first, NULL for none. */
const Word *ForthFind(const char *name, int length);

/* ForthIsWord: TRUE, 1, if x is a word of the dictionary that can be found: a cell taken
** for one, run, would fault the core. */
int ForthIsWord(Cell x);

/* ForthOnConsole: TRUE, 1, for the console's context: the words that parse its input
** or write the dictionary, the slots' included, run there alone. */
int ForthOnConsole(const Context *c);

/* ForthErrorText: What an error of ForthExecute says. */
const char *ForthErrorText(int error);

/* ForthPrintNumber, ForthPrintDigits, ForthPrintText: Through the platform's ForthEmit;
** a number with a space after it as . prints it, or without. */
void ForthPrintNumber(Cell n);
void ForthPrintDigits(Cell n);
void ForthPrintText(const char *text);

/* For words of C: the stacks of the context, each checked. A word that finds too few
** cells or no room sets the error and returns; ForthExecute then stops. */
#define FORTH_NEED(c,n)  do { if ((c)->Depth < (n)) { (c)->Error = FORTH_UNDERFLOW; \
                                 return; } } while (0)
#define FORTH_ROOM(c,n)  do { if ((c)->Depth + (n) > FORTH_STACK) { \
                                 (c)->Error = FORTH_OVERFLOW; return; } } while (0)
#define FORTH_TOP(c)     ((c)->Data[(c)->Depth - 1])
#define FORTH_POP(c)     ((c)->Data[--(c)->Depth])
/* The value first: it may read the stack, whose depth the push then moves. */
#define FORTH_PUSH(c,v)  do { Cell pushed_ = (Cell)(v); \
                              (c)->Data[(c)->Depth++] = pushed_; } while (0)

#endif /* FORTH_H */
