// Copyright (c) 2026 Bertrand Hurst. All rights reserved.
// Escapement Forth - a Forth console beside the Escapement real-time OS.
// Distributed under the terms of LICENSE at the root of this repository.
//
// test_web.js: forth.wasm driven as worker.js drives it, without the page, under Node
// (node test_web.js forth.wasm index.html worker.js view.js [step]) or JavaScriptCore
// (jsc test_web.js -- forth.wasm index.html worker.js view.js [step]), step the ms the
// browser's clock is read to, if given: 0.1 in Chrome, 1 in others. The worker and the page's
// script are parsed, not run: what the worker does is copied here; what the page makes of
// it, view.js, is run as the page runs it. The worker is let run every GAP ms, as Chrome lets it, the
// time in between caught up by the kernel: with the page called without a pause, the
// clock ran faster than the wall inside a long slot and went unseen (2026-10-25).

const node = typeof process !== "undefined";
const args = node ? process.argv.slice(2) : arguments;
// jsc's preciseTime is the wall's time, which may step back; a browser's never does, nor
// node's: kept from stepping back, as the kernel takes a step back for a pause left out
// and the test would not (a line stopped after 9999.97 ms, 2026-10-30).
let latest = 0;
const now = node ? () => performance.now() : () => (latest = Math.max(latest, preciseTime() * 1000));
const read = node ? (p) => require("fs").readFileSync(p) : (p) => new Uint8Array(readFile(p, "binary"));
const text = node ? (p) => require("fs").readFileSync(p, "utf8") : (p) => readFile(p);
const say = node ? (s) => process.stdout.write(s + "\n") : print;

const GAP = 30;      // ms between two runs of the worker, as in Chrome
const STEP = args[4] === undefined ? 0 : Number(args[4]);
// skips: The releases a pause of the browser may skip. Read to the ms, a pause under a
// step and a half cannot be told from a step of the clock, nor left out: one in a run of
// the task of 1 ms makes its next release come before it ends, as it would in such a
// browser (2026-10-25).
const SKIPS = STEP >= 1 ? 2 : 0;
const LINE = 128;    // FORTH_LINE

let forth, output = "", pins = 0, seen = [], failures = 0;
let jump = 0, stallIn = -1;   // ms the clock jumps once, at the stallIn-th reading from now
// The clock jumps pauseMs at the first reading past pauseAt in a call of the worker, not
// its first. The next jump comes 0.5 to 1.5 pauseEvery later: a pause of the browser
// lands at any time. A jump every ms, with runs of 500 us end to end, landed again and
// again at the end of a wait: a few us that a real pause almost never meets (a review,
// 2026-10-29). paused counts the jumps; seed draws the same intervals each run.
let pauseEvery = 0, pauseMs = 0, pauseAt = 0, paused = 0, callReads = -1, seed = 1;
const t0 = now(), wasm = new WebAssembly.Module(read(args[0]));
// told: The Forth let say what is left to say, the kernel's nesting broken above all, which
// it only does as the worker runs: before it is dropped for a new one, and at the end.
let broken = 0;
function told() {
  if (forth !== undefined)
    forth.web_run();
  take();
}

// boot: A Forth anew, as the page's Restart starts it.
function boot() {
  told();
  forth = new WebAssembly.Instance(wasm, { env: {
    web_now: () => {
      // One reading of the wall: a second, made only while pausing, slowed a loop that
      // reads the clock every few us by a quarter, past the budget it was promoted with.
      const wall = now();
      if (stallIn >= 0 && stallIn-- === 0)
        jump += 50;
      if (pauseEvery > 0 && callReads >= 0 && callReads++ > 0 && wall >= pauseAt) {
        jump += pauseMs;
        paused += 1;
        seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff;
        pauseAt = wall + pauseEvery * (0.5 + seed / 0x7fffffff);
      }
      const t = wall - t0 + jump;
      return STEP === 0 ? t : Math.floor(t / STEP) * STEP;
    },
    web_write: (p, n, q) => {
      for (const b of new Uint8Array(forth.memory.buffer, p, n))
        output += String.fromCharCode(b);
      pins = q >>> 0;
      seen.push(pins);
    },
  }}).exports;
}
boot();

// take: And what it says of the kernel's nesting kept, which any caller could drop.
function take() {
  const s = output;
  output = "";
  broken += s.split("nesting of the tasks broken").length - 1;
  return s;
}

// line: As the worker: what the slots printed before, then the line's own output.
function line(s) {
  const bytes = new Uint8Array(forth.memory.buffer, forth.web_line(), LINE + 1);
  for (let i = 0; i < s.length; i += 1)
    bytes[i] = s.charCodeAt(i);
  bytes[s.length] = 0;
  forth.web_run();
  const before = take();
  const start = now();
  forth.web_interpret();
  return { before, out: take(), ms: now() - start };
}

// idle: The console waiting for a line, the worker let run every GAP ms.
function idle(ms) {
  const end = now() + ms;
  while (now() < end) {
    const next = now() + GAP;
    while (now() < next)
      ;
    callReads = 0;
    forth.web_run();
    callReads = -1;
  }
  return take();
}

function check(what, ok, detail) {
  say((ok ? "ok      " : "FAILED  ") + what + (ok ? "" : ": " + JSON.stringify(detail)));
  if (!ok)
    failures += 1;
}

function number(out) {
  return parseInt(out.trim().split(/\s+/)[0], 10);
}

function near(value, expected, part) {
  return Math.abs(value - expected) <= expected * part + 2;
}

function stopAll() {
  let stops = "";
  for (let i = 0; i < 16; i += 1)
    stops += i + " stop ";
  line("16 stop 17 stop 18 stop 19 stop");
  check("every slot stopped", line(stops).out.endsWith("ok\n"));
  check("  slots lists none", /^\s*load [0-9.]+%  ok\n$/.test(line("slots").out), line("slots").out);
}

// The worker's script and the page's, a fault of syntax in either failing here.
const source = text(args[1]);
for (const [name, script] of [["worker.js", text(args[2])], ["view.js", text(args[3])],
     ["the page's script", source.slice(source.indexOf("<script>") + 8,
                                        source.indexOf("</script>", source.indexOf("<script>")))]]) {
  let fault = null;
  try {
    Function(script);
  } catch (e) {
    fault = String(e);
  }
  check(name + " parses", fault === null, fault);
}

// pend: The line pending() gives, as the page sends it.
const pend = (queue, pool) => {
  const item = V.pending(queue, pool);
  return item === null ? null : item.line;
};
// JavaScriptCore has setTimeout but no clearTimeout. view.js uses it, as browsers have it.
if (typeof clearTimeout === "undefined") {
  const cancelled = new Set(), timeout = setTimeout;
  let next = 0;
  globalThis.setTimeout = (f, ms) => {
    const id = ++next;
    timeout(() => { if (!cancelled.delete(id)) f(); }, ms);
    return id;
  };
  globalThis.clearTimeout = (id) => { cancelled.add(id); };
}
const V = Function(text(args[3]) + " return { boardLink, bluetoothLink, boardAsking, UART_SERVICE, boardFrame, boardTour, boardTrace, timeline, resolve, pending, abandon, answered, pasteLines, numbered, failedLine, full, grainOf, coarse, time, share, count, rowNames, hit, span, WINDOWS, ZOOM };")();

forth.web_init();
take();

check("5 . prints 5", line("5 .").out === "5  ok\n", line("5 .").out);

// view: The pool as worker.js reads it (platform_web.c, WebView).
function view() {
  const v = new Uint32Array(forth.memory.buffer, forth.web_view(), 2 + 20 * 11);
  const name = (a, n) => String.fromCharCode(...new Uint8Array(forth.memory.buffer, a, n));
  const slots = [];
  for (let i = 0; i < 20; i += 1) {
    const e = 2 + i * 11;
    slots.push({ state: v[e], error: v[e + 1] === 0 ? "" : name(v[e + 9], v[e + 10]),
                 name: v[e + 3] === 0 ? "" : name(v[e + 2], v[e + 3]), runs: v[e + 4], max: v[e + 5],
                 over: v[e + 6], wcet: v[e + 7], budget: v[e + 8] });
  }
  return { load: v[0], bound: v[1], slots };
}

// telemetry: The pairs of the ring written since the last call and the clock, as worker.js
// sends them; trace: the same, read.
let traceTail = 0;
function telemetry() {
  const head = forth.web_trace_head() >>> 0, ring = new Uint32Array(forth.memory.buffer, forth.web_trace(), 8192 * 2);
  const pairs = [];
  for (traceTail = Math.max(traceTail, head - 8192); traceTail < head; traceTail += 1)
    pairs.push(ring[(traceTail % 8192) * 2], ring[(traceTail % 8192) * 2 + 1]);
  return { trace: pairs, clock: forth.web_clock() >>> 0 };
}
function trace() {
  const events = [], pairs = telemetry().trace;
  for (let k = 0; k < pairs.length; k += 2)
    events.push({ t: pairs[k], kind: pairs[k + 1] & 0xff, period: (pairs[k + 1] >> 8) & 0xff,
                  over: (pairs[k + 1] >> 16) & 1 });
  return events;
}

// The tour of the page, each line answered ok, the page's order and pace, and what each
// step must show: an ok follows a word's refusal too ("too few runs  ok").
// EXAMPLES: the lines of examples/ the tour types, examples.js beside forth.wasm.
const EXAMPLES = Function(text(args[0].replace(/forth\.wasm$/, "examples.js")) + " return EXAMPLES;")();
const block = source.slice(source.indexOf("const STOP_ALL ="), source.indexOf("];", source.indexOf("const TOUR = [")) + 2);
const tour = Function("ZOOM", "EXAMPLES", block + " return TOUR;")(V.ZOOM, EXAMPLES);
check("the page has a tour", tour.length >= 6, tour.length);
check("  its code marked in pairs", tour.every((s) => ["en", "fr"].every((l) =>
      (s[l].text + s[l].watch).split("`").length % 2 === 1)), "");
// The sensors' steps type the examples they need quietly too: what they show is their
// last lines, 4 at most.
check("  each step can run alone, its pins off, blink set up but in the first and the last", tour.every((s, k) =>
      s.lines[0].startsWith("0 stop") && s.lines[1] === "-1 low" &&
      (s.setup ? s.quiet > 4 && s.lines.length - s.quiet >= 1 && s.lines.length - s.quiet <= 4 :
       s.quiet === (k === 0 || k === tour.length - 1 ? 2 : 4))), tour.map((s) => [s.id, s.quiet, s.lines.length]));
check("each step said in English and in French", tour.every((s) => ["en", "fr"].every((l) =>
      s[l] && s[l].title && s[l].text && typeof s[l].watch === "string")), "");

// Each text of the page has its French, each French its text.
const dictionary = (name) => Function(source.slice(source.indexOf("const " + name + " = {"),
                                      source.indexOf("};", source.indexOf("const " + name + " = {")) + 2) +
                                      " return " + name + ";")();
const keys = (attribute) => [...source.matchAll(new RegExp(attribute + '="(\\w+)"', "g"))].map((m) => m[1]);
for (const [attribute, name] of [["data-i18n", "FR"], ["data-i18n-label", "FR_LABEL"]]) {
  const fr = dictionary(name), html = keys(attribute);
  check("every " + attribute + " in French", html.every((k) => fr[k] !== undefined) &&
        Object.keys(fr).every((k) => html.includes(k)), [html.filter((k) => fr[k] === undefined),
        Object.keys(fr).filter((k) => !html.includes(k))]);
}
// Every text of the page's script said in both languages.
const T = Function("time", "share", "count", source.slice(source.indexOf("const T = {"),
                   source.indexOf("};", source.indexOf("const T = {")) + 2) + " return T;")(V.time, V.share, V.count);
check("each text of the script in English and in French", Object.keys(T.en).sort().join() ===
      Object.keys(T.fr).sort().join(), [Object.keys(T.en), Object.keys(T.fr)]);

check("  a slot's counts short", T.en.figures({ max: 0, budget: 1000, runs: 12345, over: 999 }).endsWith("12k runs, 999 cut") &&
      T.en.figures({ max: 0, budget: 1000, runs: 1, over: 0 }).endsWith("\n1 run") &&
      T.fr.figures({ max: 0, budget: 1000, runs: 1000, over: 1000 }).endsWith("1k fois, 1k coupés"), T.fr.figures({ max: 0, budget: 1000, runs: 1000, over: 1000 }));
check("  in French, 0 and 1 singular", T.fr.runs(0) === "0 lancement" && T.fr.runs(1) === "1 lancement" &&
      T.fr.runs(2) === "2 lancements" && T.en.runs(0) === "0 runs", [T.fr.runs(0), T.en.runs(0)]);
const summed = [200000, 1000000, 10000000].map((us) => T.fr.summary(V.span(us, "fr"), "", "").split(" :")[0]);
check("  in French, the number before dernières, in s from 1 s", summed.join("|") ===
      "Sur les 200 dernières ms|Sur la dernière seconde|Sur les 10 dernières secondes", summed);

// The timeline's rows named by the words bound in each period, the free slots left out;
// a row with none named "".
const bound = Array.from({ length: 20 }, () => ({ state: 0, name: "" }));
bound[4] = { state: 1, name: "work" };
bound[6] = { state: 2, name: "busy" };
bound[13] = { state: 2, name: "long" };
bound[17] = { state: 3, name: "press" };
check("each row named by its words", JSON.stringify(V.rowNames(bound)) === '["","work busy","","long","press"]',
      V.rowNames(bound));

// The views of the timeline, shortest first: the steps of a cost seen at 20 ms, where a run
// of 500 us takes some width.
check("the timeline's views", V.WINDOWS.join() === "20000,50000,100000,200000,500000,1000000,2000000,5000000,10000000" &&
      V.ZOOM === 20000, V.WINDOWS);
check("  the steps of a cost seen at 20 ms", ["cost", "admitted"].every((id) =>
      tour.find((x) => x.id === id).window === V.ZOOM) && tour.every((x) => x.window === undefined ||
      V.WINDOWS.includes(x.window)), tour.map((x) => x.window));

// The timeline (view.js), fed as the worker feeds it: rows 0 and 3, an instance of row 0
// each ms, of row 3 of 30 ms each second, preempted by row 0.
function feed(t, from, to) {
  const pairs = [];
  for (let at = from; at < to; at += 1000) {
    if (at % 1000000 === 0)
      pairs.push(at & 0x3fffffff, 1 | 3 << 8);
    pairs.push(at + 1 & 0x3fffffff, 1, at + 101 & 0x3fffffff, 2);
    if (at % 1000000 === 30000)
      pairs.push(at + 200 & 0x3fffffff, 2 | 3 << 8);
  }
  t.traced({ trace: pairs, clock: to & 0x3fffffff });
}
let t = V.timeline(() => {});
feed(t, 0, 13000000);
check("the timeline keeps the last 10 s", t.instances.length >= 10009 && t.instances.length <= 10020 && t.instances[0].start >= 2999000,
      [t.instances.length, t.instances[0]]);
const long = t.instances.find((i) => i.row === 3);
check("  an instance of 1 s, its runs between those of 1 ms", long.end - long.start === 30200 &&
      long.runs.length === 32, long);
t.pause();
const at = t.frozen;
feed(t, 13000000, 40000000);
check("  bounded while stopped too", t.instances.length <= 20040, t.instances.length);
check("  keeping the 10 s before it stopped", t.instances.filter((i) => i.end <= at && i.end >= at - 10000000).length >= 10009,
      t.instances.filter((i) => i.end <= at).length);
t.scroll(-100000000);
check("  scrolled back to the first of them", t.frozen === at - 10000000 + t.window, [t.frozen, at]);
t.window = 1000000;
t.reset();
check("  started anew, let go, of 200 ms", t.instances.length === 0 && t.frozen === null &&
      t.freezeRow === null && t.window === 200000, t);
let stops = 0;
t = V.timeline(() => { stops += 1; });
t.watch(3);
feed(t, 0, 2000000);
check("  stopped on the next long instance of its row, once", stops === 1 && t.frozen === 50200, [stops, t.frozen]);
t.watch(undefined);
check("  let go by a step that stops on none", t.frozen === null && t.freezeRow === null, t.frozen);
t = V.timeline(() => {});
feed(t, 0x3fff0000 - 0x3fff0000 % 1000000, 0x40100000);
check("  its clock past 2^30", t.clock === 0x40100000 && t.instances.every((i) => i.end === null || i.end > i.start),
      t.clock);

// Held under the pointer: the view stays where it was, what it shows kept, and Pause
// stops it there; let go, it follows the clock again.
t = V.timeline(() => {});
feed(t, 0, 1500000);
t.held = t.clock;
const held = t.held;
feed(t, 1500000, 5000000);
check("the timeline held under the pointer", t.edge() === held && t.frozen === null &&
      t.instances.some((i) => i.row === 3 && i.start === 1000000), [t.edge(), held]);
t.pause();
t.held = null;
check("  Pause there stops it there", t.frozen === held && t.edge() === held, [t.frozen, held]);
t.pause();
check("  let go, it follows the clock", t.edge() === t.clock, [t.edge(), t.clock]);
// Scrolled: the view stops where it was, then moves within what it keeps, Pause back to
// the clock.
t = V.timeline(() => {});
feed(t, 0, 3000000);
t.scroll(-500000);
check("the timeline scrolled stops and moves back", t.frozen === 2500000 && t.edge() === 2500000, t.frozen);
feed(t, 3000000, 4000000);
t.scroll(1000000000);
check("  no later than where it stopped", t.frozen === 3000000, t.frozen);
t.scroll(-1000000000);
check("  no earlier than its first instance", t.frozen === t.instances[0].start + t.window && t.instances[0].start === 0,
      [t.frozen, t.instances[0]]);
t.pause();
check("  Pause back to the clock", t.frozen === null && t.edge() === 4000000, t.edge());
t.held = 3500000;
t.scroll(-1000);
check("  held, stopped where it was held", t.frozen === 3499000, t.frozen);
t = V.timeline(() => {});
feed(t, 0, 12000000);
t.held = t.clock;
feed(t, 12000000, 30000000);
t.scroll(-1000000000);
check("  held long, scrolled back through the 10 s before", t.frozen === 12000000 - 10000000 + t.window, t.frozen);
t.window = 1000000;
t.scroll(0);
check("  a wider scale kept within them", t.frozen === 12000000 - 10000000 + 1000000, t.frozen);

// Zoomed: a scale step by step, kept within the views; stopped, about the time under the
// pointer; held, what a view of 10 s shows kept.
t = V.timeline(() => {});
t.zoom(1);
const finer = t.window;
t.zoom(20);
const widest = t.window;
t.zoom(-20);
check("the timeline zoomed a step, within its views", finer === 500000 && widest === 10000000 && t.window === 20000,
      [finer, widest, t.window]);
t.window = 200000;
feed(t, 0, 12000000);
t.scroll(-1000000);
t.zoom(-1, 10950000);
check("  stopped, about the time under the pointer", t.window === 100000 && t.frozen === 10975000, [t.window, t.frozen]);
t.zoom(1, 10000000);
t.zoom(1, 10000000);
check("  no later than where it stopped", t.window === 500000 && t.frozen === t.stopped, [t.frozen, t.stopped]);
t = V.timeline(() => {});
feed(t, 0, 12000000);
t.window = 10000000;
t.held = t.clock;
feed(t, 12000000, 30000000);
check("  held, the 10 s it shows kept", t.instances.some((i) => i.start === 3000001), t.instances[0]);
check("a span of the axis, in s from 1 s", V.span(2000000, "fr") === "2 s" && V.span(1250000, "fr") === "1,25 s" &&
      V.span(500000, "en") === "500 ms" && V.span(12500, "fr") === "12,5 ms", [V.span(1250000, "fr"), V.span(12500, "fr")]);

// hit: The instance of a row under the pointer, the nearest within the slack, none past it
// nor past the view's edges.
t = V.timeline(() => {});
feed(t, 0, 1000000);
const one = V.hit(t.instances, 0, 999050, 0, 0, 1000000), close = V.hit(t.instances, 0, 999140, 100, 0, 1000000);
const none = V.hit(t.instances, 0, 999500, 100, 0, 1000000);
const drawn = V.hit(t.instances, 0, 998990, 100, 0, 1000000), after = V.hit(t.instances, 0, 998990, 100, 0, 998990);
check("  the instance under the pointer", one !== null && one.start === 999001 && close === one &&
      none === null && drawn === one && after === null && V.hit(t.instances, 3, 15000, 0, 0, 1000000).start === 0,
      [one, close, none, drawn, after]);

// The lines of the tour, a word's slot named; the lines typed, as typed.
const pool = [{ state: 0, name: "" }, { state: 1, name: "work" }];
check("a line of the tour, the slot named", pend([{ line: "{work} stop", tour: true }], pool) === "1 stop");
check("  left out if none of that name", pend([{ line: "{gone} stop", tour: true }, { line: "1 .", tour: false }],
      pool) === "1 .");
check("  a line typed sent as typed", pend([{ line: ".\" {work}\"", tour: false }], pool) === ".\" {work}\"");

// A time written to the us, a run over its budget never written as the budget, nor a
// worst case admitted rounded.
let wrong = [];
for (let us = 0; us <= 1001000; us += us < 20000 ? 1 : 997)
  if (Math.round(parseFloat(V.time(us, "en")) * (/ ms/.test(V.time(us, "en")) ? 1000 : 1)) !== us)
    wrong.push(us);
check("a time written to the us", wrong.length === 0, wrong.slice(0, 5).map((us) => [us, V.time(us, "en")]));
check("  in French, a decimal comma", V.time(1500, "fr") === "1,5 ms" && V.time(1000, "fr") === "1 ms" &&
      V.time(800, "fr") === "800 µs" && V.share(700000, "fr") === "70,0 %", [V.time(1500, "fr"), V.share(700000, "fr")]);

const named = (n) => view().slots.findIndex((e) => e.state !== 0 && e.name === n);
const STEPS = {
  sensor: (out) => {
    const printed = idle(2500);
    check("  the temperature and the humidity printed each second", /2[0-2]\.\d\dC  5[0-5]\.\d\d%  0 bad/.test(printed), printed);
    const e = view().slots[named("sht")];
    check("  sht in its slot of 100 ms, far below its budget", e.runs >= 10 && e.max < e.budget / 2 && e.over === 0, e);
  },
  accel: (out) => {
    // The model's axes: x from -500 to 500 mg, y from -1000 to -875, z from -100 to 100.
    // With the worker let run every 30 ms, three runs of adxl come one after the other.
    const printed = idle(2500);
    check("  the three axes printed each second", /(^|\n)-?\d{1,3} -(1000|9\d\d|8[7-9]\d) -?\d{1,3} mg  0 bad/.test(printed), printed);
    // Its budget is 1 ms: a clock read to the ms gives a run 0 or 1000 us, never more.
    const e = view().slots[named("adxl")], below = STEP >= 1 ? e.max <= e.budget : e.max < e.budget / 2;
    check("  adxl in its slot of 10 ms, far below its budget", e.runs >= 50 && below && e.over === 0, e);
  },
  display: (out) => {
    // The whole screen sent, a character a free turn of hub: some seconds.
    const glyphs = fontOf(EXAMPLES.oled.join("\n"));
    let lines = [];
    for (let k = 0; k < 40 && !(lines[0] === "ESCAPEMENT FORTH" && /BAD$/.test(lines[7] || "")); k += 1) {
      idle(500);
      lines = screenText(1, glyphs);
    }
    check("  the display shows the two sensors", lines[0] === "ESCAPEMENT FORTH" &&
          /^T   2[0-2]\.\d\d C$/.test(lines[2]) && /^Y +-(1000|9\d\d|8[7-9]\d) MG$/.test(lines[5]) &&
          /^ {5}0 BAD$/.test(lines[7]), lines);
    const e = view().slots[named("hub")], below = STEP >= 1 ? e.max <= e.budget : e.max < e.budget / 2;
    check("  hub in its slot of 10 ms, far below its budget", e.runs >= 50 && below && e.over === 0, e);
  },
  period: (out) => {
    seen = [];
    idle(300);
    check("  GP15 lit and put out", seen.some((q) => q & 1 << 15) && seen.some((q) => !(q & 1 << 15)), seen);
    check("  blink on trial in slot 8", named("blink") === 8 && view().slots[8].state === 1, view().slots[8]);
    for (const l of tour.find((x) => x.id === "period").lines) {
      const r = pend([{ line: l, tour: true }], view().slots);
      if (r !== null)
        line(r);
    }
    seen = [];
    idle(300);
    check("  the step typed again, GP15 still blinks", seen.some((q) => q & 1 << 15) && seen.some((q) => !(q & 1 << 15)) &&
          view().slots.filter((e) => e.state !== 0 && e.name === "blink").length === 1, seen);
  },
  cost: (out) => {
    idle(300);
    const e = view().slots[named("work")];
    check("  work measured within its budget of 1 ms", e.runs > 10 && e.max >= 500 && e.max <= 1000 &&
          e.budget === 1000 && e.over === 0, e);
    line("2000 cost !");
    idle(300);
    const o = view().slots[named("work")];
    check("  past the budget by the slider, over, counted", o.over > 0, o);
    check("  its runs ended over in the trace", trace().some((x) => x.kind === 2 && x.period === 1 && x.over), "");
  },
  forever: (out) => {
    const before = view().slots[named("blink")].runs;
    seen = [];
    idle(500);
    const e = view().slots[named("forever")], b = view().slots[named("blink")];
    check("  forever cut at each run", e.runs > 10 && e.over >= e.runs - 1 && e.error === "", e);
    check("  blink goes on, never over", b.runs - before >= 4 && b.over === 0 && seen.some((q) => q & 1 << 15) &&
          seen.some((q) => !(q & 1 << 15)), [before, b, seen]);
  },
  admitted: (out) => {
    check("  work promoted", /promoted, wcet /.test(out), out);
    const v = view(), e = v.slots[named("work")];
    check("  its budget its worst case, the load counted", e.state === 2 && e.budget === e.wcet &&
          v.load > 50000 && v.bound === 700000, [e, v.load]);
  },
  preempted: (out) => {
    let froze = 0;
    const t = V.timeline(() => { froze += 1; });
    t.watch(tour.find((x) => x.id === "preempted").freeze);
    telemetry();
    idle(2200);
    t.traced(telemetry());
    const long = t.instances.find((i) => i.row === 3 && i.end !== null && i.end - i.start >= 20000);
    check("  the 1 s task preempted by a shorter one", long !== undefined && long.runs.length > 1 &&
          t.instances.some((i) => i.row < 3 && i.start > long.start && i.end < long.end), long);
    check("  the timeline stopped on it, once", froze === 1 && t.frozen > long.start &&
          t.frozen - long.start <= 200000, [froze, t.frozen, long]);
    const e = view().slots[named("long")];
    check("  long measured at its own 80 ms", e.runs >= 1 && e.max >= 79000 && e.max <= 90000 && e.over === 0, e);
    const b = view().slots[named("busy")];
    check("  busy on time, never over", b.runs > 100 && b.over === 0, b);
  },
  refused: (out) => {
    check("  promotions until the bound, then refused", (out.match(/promoted, wcet/g) || []).length >= 5 &&
          /refused, load 7/.test(out), out);
    check("  the load under its bound", view().load <= 700000, view().load);
    // One word past the limit, or two where the clock's step makes each cost more.
    check("  the last word left on trial", view().slots[11].state === 1, view().slots);
    check("  blink on trial, the words around it", named("blink") === 8, named("blink"));
  },
  fails: (out) => {
    idle(100);
    check("  bad failed, its error kept", view().slots[named("bad")].error === "stack empty", view().slots[named("bad")]);
    const before = view().slots[named("blink")].runs;
    idle(300);
    check("  blink goes on", view().slots[named("blink")].runs - before >= 2, view().slots[named("blink")]);
  },
  yours: (out) => check("  every slot free", view().slots.every((e) => e.state === 0), view().slots),
};
// play: A step typed as the page types it, each line answered ok, or compiled inside a
// definition, the last one ok, none left out, then what the step must show checked.
function play(s, label) {
  const lost = [];
  let out = "";
  for (const [i, l] of s.lines.entries()) {
    const r = pend([{ line: l, tour: true }], view().slots);
    const x = r === null ? null : line(r);
    const open = x !== null && x.out === " compiled\n" && i < s.lines.length - 1;
    if (x === null || !(x.out.endsWith("ok\n") || open) || /full|\?/.test(x.out))
      lost.push([l, x && x.out]);
    out += x === null ? "" : x.out;
  }
  check("step " + s.id + label, lost.length === 0, lost);
  check("  the step has its checks", STEPS[s.id] !== undefined, s.id);
  if (STEPS[s.id])
    STEPS[s.id](out);
}
for (const s of tour) {
  idle(300);
  play(s, "");
}
check("no release skipped by the tour", number(line("overruns .").out) <= SKIPS, line("overruns .").out);

// The steps typed again, out of order, each still showing what it says.
for (const id of ["cost", "admitted", "refused", "period", "fails", "fails", "fails", "fails", "fails", "refused",
                  "admitted", "preempted", "sensor", "accel", "sensor", "cost", "yours"]) {
  idle(250);
  play(tour.find((x) => x.id === id), " again");
}
stopAll();
traceTail = forth.web_trace_head() >>> 0;

// The catch-up: a slot of 10 ms that runs long, a task of 1 ms beside it, the worker let
// run every GAP ms; the clock passes the backlog at the console, not inside the slot.
line("variable n");
line(": tick  1 n +! ;");
line("' tick 1 every");
line(": slow  0 begin 1+ dup 100000 = until drop ;");
line("' slow 10 every");
let before = number(line("n @ .").out), start = now();
idle(2000);
let runs = number(line("n @ .").out) - before, spent = now() - start;
check("1 ms counted once a ms over 2 s, the worker held", near(runs, spent, 0.05), [runs, spent]);
check("  no release skipped", number(line("overruns .").out) <= SKIPS, line("overruns .").out);
stopAll();

// The slots preempt the console: a word typed that runs long does not hold the tick.
line("' tick 1 every");
line(": spin  0 begin 1+ dup 3000000 = until drop ;");
let r = line("n @ spin n @ swap - .");
check("the console's word preempted, once a ms", near(number(r.out), r.ms, 0.05), [r.out, r.ms]);

// And one another: a word of 1 s on top of which the tick runs.
line(": long  0 begin 1+ dup 3000000 = until drop ;");
line("' long 1000 every");
before = number(line("n @ .").out);
start = now();
idle(2500);
runs = number(line("n @ .").out) - before;
spent = now() - start;
check("1 ms runs on top of a slot of 1 s", near(runs, spent, 0.05), [runs, spent]);
check("  no release skipped", number(line("overruns .").out) <= SKIPS, line("overruns .").out);
check("  the slot of 1 s ran", /long trial runs [1-9]/.test(line("slots").out), line("slots").out);
stopAll();

// What a slot prints waits for the line to end, as on the board.
line(": hi  .\" x\" ;");
line("' hi 10 every");
r = line("1 2 + . spin 4 5 + .");
check("a slot's output not in the line's", r.out.startsWith("3 9  ok\n") && /^x*$/.test(r.out.slice(8)), r.out);
check("  but after it", r.out.length > 8, r.out);
check("  nothing dropped", number(line("dropped .").out) === 0, line("dropped .").out);
stopAll();
idle(100);

// Words on an event (#65): run once a signal, from the console or a slot, on top of the
// slot that signals; after a delay; never once stopped. Their instances are on the
// timeline's row 4.
line("variable presses  : press  1 presses +! ;");
const event = number(line("' press event").out.replace("slot", ""));
const pressed = () => number(line("presses @ .").out);
check("a word bound to an event", event === 16 && view().slots[16].state === 3 && view().slots[16].name === "press", event);
idle(100);
check("  not run before its signal", pressed() === 0, pressed());
trace();
line("16 signal");
idle(60);
check("  run once a signal", pressed() === 1, pressed());
const runsOf = trace().filter((x) => x.period === 4 && (x.kind === 1 || x.kind === 2));
check("  one instance on the row of the events", runsOf.map((x) => x.kind).join() === "1,2" && runsOf[1].over === 0, runsOf);
line("16 200 after");
idle(100);
check("  not before the delay of AFTER", pressed() === 1, pressed());
idle(200);
check("  once after it", pressed() === 2, pressed());
line(": ring  16 signal ;");
line("' ring 100 every");
before = pressed();
idle(1050);
runs = pressed() - before;
check("  signaled by a slot, once a release", runs >= 9 && runs <= 13, runs);
line("0 stop 8 stop");
// At once: before the slot reads its next word, not at the end of the next 1 ms slot.
line("variable asked  variable missed  : ring-now  presses @ 16 signal presses @ = if 1 missed +! then 1 asked +! ;");
line("' ring-now 10 every");
idle(1000);
const missed = number(line("missed @ .").out), asked = number(line("asked @ .").out);
check("  on top of the slot that signaled it, at once", asked > 50 && missed === 0, [asked, missed]);
line("4 stop");
line(": stuck  begin again ;  ' stuck event");
line("17 signal");
idle(60);
check("  cut at its budget", view().slots[17].over === 1 && view().slots[17].budget === 500 &&
      trace().some((x) => x.period === 4 && x.kind === 2 && x.over === 1), view().slots[17]);
// On an edge of a pin, which HIGH, LOW and TOGGLE make: the edge asked for alone, once.
line("4 low  16 4 on-rise");
before = pressed();
line("4 high");
idle(60);
check("  on the rising edge of a pin", pressed() === before + 1, [before, pressed()]);
line("4 high  4 low  8 toggle");
idle(60);
check("  not on its falling edge, nor another pin's", pressed() === before + 1, [before, pressed()]);
line("16 0 on-rise  16 4 on-fall  4 toggle");
idle(60);
check("  nor on the rising one any more", pressed() === before + 1, [before, pressed()]);
line("4 toggle");
idle(60);
check("  but on the falling one", pressed() === before + 2, [before, pressed()]);
line("16 0 on-fall");
before = pressed();
line("16 50 after 16 stop");
idle(150);
check("  not run once stopped", pressed() === before, pressed());
line("");
check("  its nesting whole, from the first test on", broken === 0, broken);
stopAll();
idle(100);

// Five runs one on top of another, a period each and an event's: each SPEND holds its own
// time, not that of the run above it. e starts late in a ms, for d to come in its middle;
// 300, not 400: a SPEND counts from the start of the run, before e reads the clock.
line("variable short  variable deep");
line(": e  now 400 spend now swap - 300 < if 1 short +! then 1 deep +! ;  ' e event");
line(": a  90000 spend ;  : b  9000 spend ;  : c  700 spend 16 signal 100 spend ;  : d  50 spend ;");
line("' a 1000 every ' b 100 every ' c 10 every ' d 1 every");
idle(4000);
const deep = number(line("deep @ .").out), short = number(line("short @ .").out);
check("a SPEND under and over four others holds its time", deep > 100 && short === 0, [deep, short]);
stopAll();
idle(100);

// Two SPENDs in one run hold the word's own time of both, 800 us, within its budget of
// 1 ms: read to the ms, the second, counted from its own start, waited a whole step more,
// and the run read 2 ms, over its budget, as a step of the clock before one SPEND did.
line(": twice  300 spend 500 spend ;");
r = line("' twice 10 every");
idle(300);
let e = view().slots[number(r.out.replace("slot", ""))];
check("two spends of a run held as one, within its budget", e.runs > 10 && e.max >= 800 - STEP * 1000 &&
      e.max <= 1000 && e.over === 0, e);
stopAll();
idle(100);

// Short pauses of the browser in the runs of a promoted word are not its own: in Chrome,
// 0.2 to 0.6 ms, under WEB_STALL_US, made a word of 500 us promoted with a budget of
// 626 us run past it (2026-10-29); here 0.15 and 0.3 ms. Read to the ms, such a pause is
// under a step and cannot be seen. churn, a loop of some 400 us, reads the clock only at
// the Forth's checks of its budget, every few us: a jump past a step there is a pause too
// (a review). A word promoted gets the longest run of its trial and a quarter as budget;
// churn's own time varies more than that under jsc as it compiles and collects, and a
// trial of 300 ms let it pass its budget by itself, up to 7 runs in 100: its trial is
// longer (2026-10-30). Under node it is left out: there churn passed its budget by itself
// on the CI's runner, 6 runs in 100, and the code that counted the pauses went over it no
// more often than the code that leaves them out, 0 runs in 100 for both (2026-10-30).
if (STEP < 1) {
  line("variable n  20000 n !");
  line(": churn  0 begin 1+ dup n @ = until drop ;");
  r = line("now churn now swap - .");
  check("churn timed", number(r.out) > 0, r.out);
  line(Math.round(20000 * 400 / number(r.out)) + " n !");
  line(": work  500 spend ;");
}
for (const [word, ms] of STEP < 1 ? [["work", 0.15], ["work", 0.3]].concat(node ? [] : [["churn", 0.3]]) : []) {
  r = line("' " + word + " 10 every");
  const slot = number(r.out.replace("slot", ""));
  idle(word === "churn" ? 1500 : 300);
  line(slot + " promote");
  const before = view().slots[slot].runs, from = paused;
  pauseEvery = 1;
  pauseMs = ms;
  idle(1000);
  pauseEvery = 0;
  e = view().slots[slot];
  check("short pauses of the browser left out of a promoted " + word + ", of " + ms + " ms", e.state === 2 &&
        e.runs - before > 80 && paused - from > 20 && e.over === 0, [e, before, paused - from]);
  stopAll();
  idle(100);
}

// A pause of the browser inside a call is left out of the clock: the browser's clock
// jumping 50 ms while the console waits 300 ms, the wait still takes 300, not 250.
stallIn = 1000;
r = line("now 300 ms now swap - .");
check("a pause of the browser left out of the clock", near(number(r.out), 300000, 0.02) && r.ms >= 295, [r.out, r.ms]);
stallIn = -1;

// A line that does not end is stopped after 10 s, the console answering after it.
line(": forever  begin again ;");
r = line("forever");
check("a line that loops interrupted", r.out.includes("interrupted"), r.out);
check("  after 10 s", r.ms >= 10000 && r.ms < 11000, r.ms);
check("  the console answers after it", line("5 .").out === "5  ok\n");

// The 10 s are the wall's, the pauses left out of a word's time counted: on a busy machine
// such a line ran 34 s (2026-11-01). The clock jumps 5 ms about every 5 ms of the line.
pauseEvery = 5;
pauseMs = 5;
pauseAt = 0;
callReads = 0;
r = line("forever");
callReads = -1;
pauseEvery = 0;
check("a line that loops interrupted, with pauses of the browser", r.out.includes("interrupted"), r.out);
check("  after 10 s with its pauses", r.ms < 8000, r.ms);

// A period whose slots are all taken: the page says so apart from a full dictionary, that
// stop frees one, not Restart.
stopAll();
line(": w ;");
let crowded = "";
for (let k = 0; k < 5; k += 1)
  crowded = line("' w 1000 every").out;
check("a period full, the page says so apart", V.full(crowded) === "period", crowded);
stopAll();
crowded = "";
for (const ms of [1, 1, 1, 1, 10, 10, 10, 10, 100, 100])
  crowded = line("' w " + ms + " every").out;
check("the processor full, the page says so apart", V.full(crowded) === "processor", crowded);
stopAll();

// The tour typed again and again fills the dictionary: the page then says so, and that
// Restart empties it.
let filled = null;
for (let k = 0; k < 400 && filled === null; k += 1)
  for (const l of tour.find((x) => x.id === "cost").lines) {
    const out = line(pend([{ line: l, tour: true }], view().slots)).out;
    if (/dictionary full/.test(out))
      filled = out;
  }
check("the tour again and again fills the dictionary, the page says so", filled !== null && V.full(filled) === "dictionary",
      filled);

// A line of the tour that fails leaves the rest of its step out: the words it defines
// would else be bound as they were before, or the slider set a variable not read.
boot();
forth.web_init();
take();
for (const [l, expected] of [["5 .", true], [": w  1 ;", true], ["nothing", false], ["1 0 /", false],
                             ["0 promote", true]]) {
  const out = line(l).out;
  check("a line " + (expected ? "answered: " : "failed: ") + l, V.answered(out) === expected, out);
}
line(": hi  .\" x\" ;");
line("' hi 10 every");
line(": spin  0 begin 1+ dup 3000000 = until drop ;");
const printed = line("spin").out;
check("  a slot's output after the ok, answered", /ok\nx/.test(printed) && V.answered(printed), printed);
// A paste, in lines the console takes: a line of a definition is answered too.
check("a line that goes on a definition, answered", V.answered(" compiled\n"), "");
{
  const p = V.pasteLines("\tone  two\r\n\n  three\x03four\nlast", 127);
  check("a paste in lines, no empty one, no control byte", p.tooLong === 0 && p.lines.length === 3 &&
        p.lines[0] === " one  two" && p.lines[1] === "  three four" && p.lines[2] === "last", p.lines);
  const long = V.pasteLines("ok\n" + "é".repeat(64) + "\nok", 127);
  check("a line past the limit in bytes is named", long.tooLong === 2, long.tooLong);
  const gap = V.pasteLines("a\n\n" + "x".repeat(200), 127);
  check("a line past the limit is named as pasted, the empty ones counted", gap.tooLong === 3, gap.tooLong);
  check("a line just at the limit passes", V.pasteLines("x".repeat(127) + "\ny", 127).tooLong === 0, "");
  // The editor's lines: a paste's, each with its number in the text.
  const n = V.numbered(": a\r\n\n\t1 ;\n \nlast", 1, 127);
  check("the editor's lines keep their numbers past the empty ones",
        n.tooLong === 0 && n.lines.map((l) => l.at + l.line).join() === "1: a,3 1 ;,5last", n);
  check("  counted from where a selection starts", V.numbered("a\n\nb", 7, 127).lines.map((l) => l.at).join() === "7,9", "");
  const far = V.numbered("a\n\n" + "x".repeat(128) + "\nb", 7, 127);
  check("  the one past the limit named so, and none given", far.tooLong === 9 && far.lines.length === 0, far);
  const q = [{ line: "1", tour: false, paste: true }, { line: "2", tour: false }, { line: "3", tour: true }];
  V.abandon(q, "paste");
  check("a failed paste leaves out its own lines only", q.length === 2 && q[0].line === "2" && q[1].line === "3", q);
  const sent = [], printed = [];
  const b = V.boardTour({ send: (l) => sent.push(l), askSlots: () => {}, print: (t) => printed.push(t),
                          line: () => {}, done: () => {}, stopped: () => printed.push("STOPPED") });
  b.add(": a", false, false, true);
  b.add("1 ;", false, false, true);
  b.add("nope", false, false, true);
  b.add("9 .", false, false, true);
  b.text(": a compiled\n"); b.slots([]);
  check("a paste goes on after compiled", sent[1] === "1 ;", sent);
  b.text("1 ; ok\n"); b.slots([]);
  check("then after ok", sent[2] === "nope", sent);
  b.text("nope ?\n"); b.slots([]);
  check("a line that failed stops the paste and says so", sent.length === 3 && printed.includes("STOPPED") && !b.busy(), [sent, printed]);
  // The editor's: told of each line that ended, and of the one that failed with its answer.
  const told = [];
  const ed = V.boardTour({ send: () => {}, askSlots: () => {}, print: () => {}, line: () => {}, done: () => {},
                           ended: (at) => told.push(at.line), stopped: (at, said) => told.push(at && at.line, said) });
  for (const [k, l] of ["1", "nope", "2"].entries())
    ed.add(l, false, false, true, { line: 3 + k });
  ed.text("1 ok\n"); ed.slots([]);
  ed.text("nope ?\n"); ed.slots([]);
  check("a line of the editor that failed says which, and what was answered", told.join("|") === "3|4| ?\n" && !ed.busy(), told);
  told.length = 0;
  ed.add("1", false, false, true, { line: 1 });
  ed.interrupt();
  ed.text("1 interrupted\n"); ed.slots([]);
  check("  Ctrl-C stops them, of no line's failure", told[0] === undefined && !told.includes("1 interrupted\n"), told);
  // Two runs at once, a console's paste and the editor's: the failure of one leaves the other.
  const both = [], bothTold = [], one = {}, two = {};
  const pair = V.boardTour({ send: (l) => both.push(l), askSlots: () => {}, print: () => {}, line: () => {}, done: () => {},
                             ended: () => {}, stopped: (at, said) => bothTold.push(at, said) });
  pair.add("nope", false, false, one);
  pair.add("left", false, false, one);
  pair.add("kept", false, false, two, { line: 1 });
  pair.text("nope ?\n"); pair.slots([]);
  check("a paste that failed keeps the lines of another", both.join() === "nope,kept" && bothTold[1] === " ?\n", [both, bothTold]);
  // A line typed on a board has its own answer: it is not the next one's.
  const aloneTold = [];
  let aloneAsks = 0;
  const alone = V.boardTour({ send: () => {}, askSlots: () => { aloneAsks += 1; }, print: () => {}, line: () => {}, done: () => {},
                              ended: (at) => aloneTold.push(at.line), stopped: (at, said, typed) => aloneTold.push(at ? "failed " + at.line : typed) });
  alone.add("1500 ms", false, false, false);
  alone.add("nosuch", false, false, one, { line: 1 });
  alone.text("1500 ms ok\n"); alone.slots([]);
  alone.text("nosuch ?\n"); alone.slots([]);
  check("a line typed before the editor's does not answer for it", aloneTold.join() === "failed 1", aloneTold);
  alone.add("1500 ms", false, false, false);
  const before = aloneAsks;
  alone.interrupt();
  check("  Ctrl-C asks its slots again, no paste to tell of", aloneAsks === before + 1 && aloneTold.length === 1, [aloneAsks, aloneTold]);
  alone.text("1500 ms interrupted\n"); alone.slots([]);
  alone.add("1", false, false, one);
  alone.interrupt();
  check("  a console's paste told apart from the editor's lines", aloneTold[1] === "paste", aloneTold);
  alone.text("1 interrupted\n"); alone.slots([]); alone.slots([]);
  alone.add("1000 ms", false, false, false);
  alone.add("spin", false, false, false);
  alone.interrupt(true);
  alone.text("1000 ms interrupted\n"); alone.slots([]);
  check("  Stop leaves out a line typed and not sent yet", !alone.busy() && aloneTold[2] === "typed", aloneTold);
  check("  an ok the line prints does not hide its error", !V.answered("ok\n nosuch ?\n") && V.answered("1 ok\ntick\n") &&
        V.answered("nosuch ?\n ok\n") && !V.answered(" ok"), "");
  check("  the answer of a line that failed, not what a slot printed after",
        V.failedLine("9 nosuch  nosuch ?\ntick\n") === "9 nosuch  nosuch ?" && V.failedLine("1\n x thrown -7\n5\n") === "x thrown -7" &&
        V.failedLine("a\nb\n") === "b", "");
  // A line, or what it asks, lost on the way: asked again after a while, once and then less
  // often; what comes back late for a line ends no other.
  const lost = [], lostTold = [];
  let lostAsks = 0;
  const gone = V.boardTour({ send: (l) => lost.push(l), askSlots: () => { lostAsks += 1; }, print: () => {}, line: () => {}, done: () => {},
                             ended: (at) => lostTold.push("ended " + at.line), stopped: (at, said) => lostTold.push("failed " + at.line + said) });
  const ticks = (count) => { for (let k = 0; k < count; k += 1) gone.tick(); };
  gone.tick();
  check("nothing under way, nothing asked again", lostAsks === 0, lostAsks);
  gone.add("1", false, false, one, { line: 1 });
  gone.add("2", false, false, one, { line: 2 });
  gone.add("3", false, false, one, { line: 3 });
  ticks(99);
  check("a line's slots not asked again too soon", lostAsks === 1, lostAsks);
  ticks(1);
  check("  asked again then, and less often", lostAsks === 2 && (ticks(150), lostAsks === 2) && (ticks(50), lostAsks === 3), lostAsks);
  gone.text("1 1 ok\n"); gone.slots([]);
  check("  the first answer ends the line", lost.join() === "1,2" && lostTold.join() === "ended 1", [lost, lostTold]);
  gone.text("tick\n"); gone.slots([]); gone.slots([]);
  check("  the others end no other line, a slot printing or not", lost.length === 2 && lostTold.length === 1, [lost, lostTold]);
  gone.text("2  ok\n"); gone.slots([]);
  check("  which ends at its own", lost.join() === "1,2,3" && lostTold[1] === "ended 2", [lost, lostTold]);
  gone.slots([]);
  check("a line lost whole still waits", gone.busy(), "");
  ticks(100); gone.slots([]);
  check("  and is said lost by an answer asked for long after it", !gone.busy() && lostTold[2] === "failed 3", lostTold);
  gone.add("4", false, false, false);
  gone.interrupt(); gone.slots([]);
  check("  or after a Ctrl-C", !gone.busy(), "");
  // Asked by the page before the line, the slots may come after it, and after what one printed.
  const early = [];
  const poll = V.boardTour({ send: () => {}, askSlots: () => {}, print: () => {}, line: () => {}, done: () => {},
                             ended: (at) => early.push("ended " + at.line), stopped: (at, said) => early.push("failed " + at.line + said) });
  poll.add("1", false, false, one, { line: 1 });
  poll.text("tick\n"); poll.slots([]);
  check("slots asked before a line do not end it, a slot printing", poll.busy() && early.length === 0, early);
  poll.text("1  ok\n"); poll.slots([]);
  check("  its own do", !poll.busy() && early.join() === "ended 1", early);
  // A failed paste says nothing of a tour step that came during it, which still runs, and the
  // other way round.
  const ran = [], ends = [];
  const mix = V.boardTour({ send: (l) => ran.push(l), askSlots: () => {}, print: () => {}, line: () => {},
                            done: (f) => ends.push(f), stopped: () => {} });
  mix.add("nope", false, false, true);
  mix.add("drop", false, false, true);
  mix.add("step", true, false);
  mix.text("nope ?\n"); mix.slots([]);
  mix.text("step ok\n"); mix.slots([]);
  check("a failed paste keeps the tour's lines, their step not failed",
        ran.join() === "nope,step" && ends[ends.length - 1] === false, [ran, ends]);
  const ran2 = [], ends2 = [];
  const mix2 = V.boardTour({ send: (l) => ran2.push(l), askSlots: () => {}, print: () => {}, line: () => {},
                             done: (f) => ends2.push(f), stopped: () => {} });
  mix2.add("nope", true, false);
  mix2.add("pasted", false, false, true);
  mix2.text("nope ?\n"); mix2.slots([]);
  check("a failed tour line keeps the paste's lines", ran2.join() === "nope,pasted", ran2);
  // Ctrl-C: the rest left out at once, the slots asked again in case the ask was lost.
  const c = [], notes = [];
  let asks = 0;
  const cut = V.boardTour({ send: (l) => c.push(l), askSlots: () => { asks += 1; }, print: () => {}, line: () => {},
                            done: () => {}, stopped: () => notes.push("STOPPED") });
  cut.add("1", false, false, true);
  cut.add("2", false, false, true);
  cut.interrupt();
  check("Ctrl-C stops a paste and says so once", notes.length === 1 && asks === 2, [notes, asks]);
  cut.text("1 interrupted\n"); cut.slots([]);
  check("  the rest not sent, the note not repeated, no line held",
        c.join() === "1" && notes.length === 1 && !cut.busy(), [c, notes]);
  const none = [];
  let asksNone = 0;
  const idle = V.boardTour({ send: () => {}, askSlots: () => { asksNone += 1; }, print: () => {}, line: () => {},
                             done: () => {}, stopped: () => none.push("STOPPED") });
  idle.interrupt();
  idle.add("step", true, false);
  idle.interrupt();
  check("Ctrl-C outside a paste says nothing and asks nothing more", none.length === 0 && asksNone === 1, [none, asksNone]);
}
const queue = [{ line: "1 .", tour: true }, { line: "2 .", tour: false }, { line: "3 .", tour: true }];
V.abandon(queue, "tour");
check("  the rest of the tour's lines left out, not those typed", queue.length === 1 && queue[0].line === "2 .", queue);

// A clock read to 16.7 ms, as Firefox's resistFingerprinting reads it: the page says the
// kernel cannot keep time, not with a clock to the ms or finer.
for (const [to, expected] of [[16.667, true], [1, false], [0.1, false], [0, false]]) {
  const g = V.grainOf(() => to === 0 ? now() : Math.floor(now() / to) * to);
  check("a clock read to " + to + " ms " + (expected ? "" : "not ") + "said too coarse", V.coarse(g) === expected &&
        (to === 0 || Math.abs(g - to * 1000) <= 1), g);
}

// Each step of the tour on a Forth anew, as after a Restart: each stands alone.
for (const s of tour) {
  boot();
  forth.web_init();
  take();
  traceTail = 0;
  play(s, " alone");
}

// The I2C model (chip_web.c) against a Pico: web/test/i2c_reference.fs pasted after
// examples/i2c.fs, its output against what the bench's Pico printed,
// i2c_reference.txt. Each change of the registers, the last of a watch to be compared:
// the same state, seen between the Pico's two readings around it, which come every
// 107 us, read one register after the other. TX_OVER, RX_OVER and RX_UNDER are left
// out, but where a scenario sets them: the Pico kept TX_OVER past a disable once, not the
// next time, and the model clears them all. On the browser's clock read to the us only:
// read to 0.1 ms or to the ms, a pause of 6500 us waits 7000, and the exchanges there go
// by steps of the clock.
const dir = args[1].replace(/index\.html$/, "");
const SCENARIOS = new Set(["id", "ack", "absent", "absent-read", "write", "overflow", "measure",
  "busy", "ready", "again", "adxl", "devid", "hold", "user", "flushed", "cleared", "full", "drain",
  "rx-full", "rx-drain", "under", "tar", "pair", "repeated", "late-off"]);
const STICKY = 0x0B, SLACK = 50;
const SETS = { overflow: 0x08, "rx-full": 0x02, under: 0x01 };
// overflow: when the TX FIFO is full depends on how fast the Forth writes it, 20 entries
// in some 170 us on the Pico, during which the controller takes one or two more.
const UNTIMED = new Set(["overflow"]);

function paste(path) {
  let out = "";
  for (const l of text(path).split("\n"))
    out += line(l).out;
  return out;
}

function scenarios(out) {
  const list = [];
  for (const raw of out.split("\n")) {
    const l = raw.replace(/\s*ok$/, "").trim();
    if (l === "" || l === "compiled" || l.startsWith("\\"))
      continue;
    const words = l.split(/\s+/);
    if (SCENARIOS.has(words[0])) {
      list.push({ head: l, blocks: [], other: [] });
      continue;
    }
    const at = list[list.length - 1];
    if (at === undefined)
      continue;
    if (words.length === 6 && words.every((w) => /^-?\d+$/.test(w))) {
      const s = words.map(Number), b = at.blocks[at.blocks.length - 1];
      // The readings of one watch come 40 us apart at least (next? in i2c_reference.fs).
      if (b === undefined || s[0] - b[b.length - 1][0] < 40)
        at.blocks.push([s]);
      else
        b.push(s);
    }
    else
      at.other.push(l);
  }
  return list;
}

function i2cChecks() {
  boot();
  forth.web_init();
  take();
  paste(dir + "../examples/i2c.fs");
  const scan = line("1 i2c-scan").out;
  check("i2c: the scan finds the three devices", scan.startsWith("3c 44 53 3 found"), scan);
  if (STEP !== 0)
    return;
  const ref = scenarios(text(dir + "test/i2c_reference.txt"));
  const got = scenarios(paste(dir + "test/i2c_reference.fs"));
  check("i2c: the reference's scenarios, each run", got.length === ref.length &&
        got.every((g, i) => g.head === ref[i].head), got.map((g) => g.head));
  for (let i = 0; i < Math.min(ref.length, got.length); i += 1) {
    const r = ref[i], g = got[i], name = r.head.split(" ")[0];
    check("i2c " + r.head + ": what it printed", JSON.stringify(g.other) === JSON.stringify(r.other),
          { pico: r.other, page: g.other });
    if (g.blocks.length !== r.blocks.length) {
      check("i2c " + r.head + ": its watches", false, { pico: r.blocks.length, page: g.blocks.length });
      continue;
    }
    r.blocks.forEach((rb, k) => {
      const rs = rb[rb.length - 1], gs = g.blocks[k][g.blocks[k].length - 1];
      const from = rb.length > 1 ? rb[rb.length - 2][0] : 0;
      const same = rs[1] === gs[1] && (rs[2] & ~STICKY) === (gs[2] & ~STICKY) &&
                   rs.slice(3).every((v, j) => v === gs[3 + j]);
      const set = SETS[name] === undefined || (rs[2] & gs[2] & SETS[name]) === SETS[name];
      check("i2c " + r.head + ": its last state, " + rs.slice(1).join(" "), same && set, { pico: rs, page: gs });
      // Not before the Pico's reading before it: the model does not run ahead. Not
      // after the Pico's reading of it is told, not counted: the page runs in real time,
      // and on a loaded machine its Forth writes the registers later than the Pico did
      // (on GitHub's runners, 1785 us for 1534 on 2026-12-17, and passing on a rerun).
      if (!UNTIMED.has(name)) {
        check("  reached after " + from + " us", gs[0] >= from - SLACK, { pico: rb, page: g.blocks[k] });
        if (gs[0] > rs[0] + SLACK)
          say("late    reached at " + gs[0] + " us, the Pico by " + rs[0] + ": not counted");
      }
    });
  }
  // A measure asked after a read left held, on a Forth anew: the Pico measured it, and
  // printed 0 6 (2026-11-20).
  boot();
  forth.web_init();
  take();
  paste(dir + "../examples/i2c.fs");
  line("1 i2c-port constant bus  bus i2c-setup");
  line(": push ( x -- ) bus data ! ;");
  line(": ask $44 bus i2c-to $2FD push begin bus idle? until ;");
  line(": take $44 bus i2c-to 5 0 do $100 push loop $300 push begin bus idle? until " +
       "bus $34 + @ $40 and . bus $78 + @ . ;");
  line(": pause ( us -- ) now begin now over - >r over r> < until 2drop ;");
  line(": part $44 bus i2c-to $100 push $100 push 2000 pause ;");
  line("ask");
  idle(100);
  line("part");
  line("ask");
  idle(100);
  const held = line("take").out;
  check("i2c: a measure asked after a read left held", held === "0 6  ok\n", held);
  // The clock wraps every 2^32 us, some 71.6 min: a measure asked, then read 10 s short
  // of 2^32 us later. The clock then reads 10 s less than when it was asked.
  const WRAP_MS = 4294967.296 - 10000;
  line("ask");
  idle(100);
  jump += WRAP_MS;
  idle(100);
  const late = line("take").out;
  jump -= WRAP_MS;
  boot();
  forth.web_init();
  check("i2c: a measure read past the clock's wrap", late === "0 6  ok\n", late);
}
i2cChecks();

// examples/sht4x-after.fs: each measure read by the events that after asks for. Then the
// sensor gone, its address changed: counted, nothing more read, and measures again once back.
function afterChecks() {
  if (STEP !== 0)
    return;
  boot();
  forth.web_init();
  take();
  paste(dir + "../examples/i2c.fs");
  const pasted = paste(dir + "../examples/sht4x-after.fs");
  check("sht4x-after: its events in the slots it names", /slot 16[^]*slot 17/.test(pasted), pasted);
  const printed = idle(3500);
  check("  the temperature and the humidity printed", /2[0-2]\.\d\dC  5[0-5]\.\d\d%  0 bad/.test(printed), printed);
  const read = () => line("good @ . bad @ .").out.split(" ").map(Number);
  const [good, bad] = read(), s = view().slots;
  check("  one run of each event a measure", good >= 2 && bad === 0 &&
        s[16].runs - good <= 1 && s[17].runs === good && s[16].over + s[17].over === 0, [good, bad, s[16], s[17]]);
  line("$45 bus i2c-to");
  idle(2500);
  const [good2, bad2] = read(), taken = view().slots[17].runs;
  check("  no sensor: counted bad, nothing read", bad2 >= 2 && good2 - good <= 1 && taken - good2 <= 1, [good2, bad2, taken]);
  line("$44 bus i2c-to");
  idle(2500);
  check("  read again once it is back", read()[0] >= good2 + 2, read());
  // Two bytes of a measure read and left there, as by a take cut at its budget.
  line("12 stop");
  idle(100);
  line("$2FD bus data !");
  idle(100);
  line("$100 bus data ! $300 bus data !");
  idle(20);
  const left = line("received .").out, [good3, bad3] = read();
  line("' ask 1000 every");
  idle(2500);
  const [good4, bad4] = read();
  check("  the bytes a run cut short left are dropped", left === "2  ok\n" && good4 >= good3 + 2 && bad4 === bad3,
        [left, good3, bad3, good4, bad4]);
  // An abort with no i2c-to after it, which would clear it: a read with no measure asked.
  line("12 stop");
  idle(100);
  line("$300 bus data !");
  idle(20);
  const aborted = line("bus aborted? .").out, good5 = read()[0];
  line("' ask 1000 every");
  idle(3000);
  // The first measure is lost to the abort, and a third may not end in time.
  check("  measures again after an abort", aborted === "-1  ok\n" && read()[0] > good5, [aborted, good5, read()]);
}
afterChecks();

// The display at $3C: examples/hub.fs and oled.fs on I2C1, the text read back from the
// pixels with oled.fs's font, as the page draws them. On the clock to the us only: some
// 10 s, the worker let run every 30 ms.
function fontOf(src) {
  const glyphs = {};
  for (const m of src.matchAll(/((?:\$[0-9A-F]{2} ){5})(32|char (\S)) glyph/g))
    glyphs[m[2] === "32" ? " " : m[3]] = m[1].trim().split(" ").map((h) => parseInt(h.slice(1), 16));
  return glyphs;
}
function screenText(port, glyphs) {
  const px = new Uint8Array(forth.memory.buffer, forth.web_screen(port), 128 * 64), lines = [];
  for (let row = 0; row < 8; row += 1) {
    let s = "";
    for (let c = 0; c < 21; c += 1) {
      const cols = [0, 1, 2, 3, 4, 5].map((k) => {
        let v = 0;
        for (let b = 0; b < 8; b += 1)
          v |= px[(row * 8 + b) * 128 + c * 6 + k] << b;
        return v;
      });
      const ch = cols[5] === 0 ? Object.keys(glyphs).find((g) => glyphs[g].every((v, i) => v === cols[i])) : undefined;
      s += ch === undefined ? "?" : ch;
    }
    lines.push(s.replace(/ +$/, ""));
  }
  return lines;
}
function screenChecks() {
  if (STEP !== 0)
    return;
  boot();
  forth.web_init();
  take();
  paste(dir + "../examples/i2c.fs");
  paste(dir + "../examples/hub.fs");
  check("oled: nothing sent to the displays before oled.fs",
        forth.web_screen_changes(0) === 0 && forth.web_screen_changes(1) === 0,
        [forth.web_screen_changes(0), forth.web_screen_changes(1)]);
  const glyphs = fontOf(text(dir + "../examples/oled.fs"));
  check("oled: its font read, the space to Z", Object.keys(glyphs).length === 59, Object.keys(glyphs).length);
  paste(dir + "../examples/oled.fs");
  let lines = [];
  for (let k = 0; k < 40 && !(lines[0] === "ESCAPEMENT FORTH" && /BAD$/.test(lines[7] || "")); k += 1) {
    idle(500);
    lines = screenText(1, glyphs);
  }
  const want = [/^ESCAPEMENT FORTH$/, /^$/, /^T   2[0-2]\.\d\d C$/, /^H   5[0-5]\.\d\d %$/,
                /^X +-?\d{1,3} MG$/, /^Y +-(1000|9\d\d|8[7-9]\d) MG$/, /^Z +-?\d{1,3} MG$/, /^ {5}0 BAD$/];
  check("oled: the text of the screen, in oled.fs's font", lines.length === 8 && want.every((w, i) => w.test(lines[i])), lines);
  check("  the display of I2C0 left alone", forth.web_screen_changes(0) === 0, forth.web_screen_changes(0));
  check("  no exchange lost or failed", line("bad @ . lost @ .").out === "0 0  ok\n", line("bad @ . lost @ .").out);
  // The commands oled.fs does not send, at the console, the slots stopped: what the display
  // shows, against the screen before. A word of 8 bytes at most, to stay in one line.
  for (let i = 0; i < 16; i += 1)
    line(i + " stop");
  const pixels = () => new Uint8Array(forth.memory.buffer, forth.web_screen(1), 128 * 64).slice();
  const before = pixels();
  const send = (bytes) => (line("$3C target " + bytes.map((b) => b + " push").join(" ") + " $200 push"), idle(20), pixels());
  const same = (f) => (px) => px.every((v, i) => v === f(i % 128, Math.floor(i / 128)));
  check("  $A7 inverts each pixel", same((x, y) => 1 - before[y * 128 + x])(send([0, "$A7"])), "");
  check("  $A0 mirrors it", same((x, y) => 1 - before[y * 128 + 127 - x])(send([0, "$A0"])), "");
  check("  $C0 turns it upside down", same((x, y) => 1 - before[(63 - y) * 128 + 127 - x])(send([0, "$C0"])), "");
  check("  back with $A6, $A1 and $C8", same((x, y) => before[y * 128 + x])(send([0, "$A6", "$A1", "$C8"])), "");
  check("  $AD takes a byte: its $50 not a start line", same((x, y) => before[y * 128 + x])(send([0, "$AD", "$50"])), "");
  check("  $C1 to $CF as $C0 or $C8: their bit 3", same((x, y) => before[(63 - y) * 128 + x])(send([0, "$C7"])) &&
        same((x, y) => before[y * 128 + x])(send([0, "$CF"])), "");
  check("  $AE puts it all out, the screen kept", send([0, "$AE"]).every((v) => v === 0) &&
        same((x, y) => before[y * 128 + x])(send([0, "$AF"])), "");
}
screenChecks();

// boardLink, on a port made up: what the Pico sends, what it is sent, how it ends.
async function boardLinkChecks() {
  // jsc has neither: enough of them for these checks.
  if (typeof TextDecoder === "undefined") {
    globalThis.TextEncoder = class { encode(t) { return Uint8Array.from(Array.from(t, (c) => c.charCodeAt(0))); } };
    globalThis.TextDecoder = class {
      kept = [];
      decode(bytes) {
        const all = this.kept.concat(Array.from(bytes));
        const lead = all.length > 0 && all[all.length - 1] >= 0xC0;
        this.kept = lead ? [all.pop()] : [];
        return decodeURIComponent(all.map((b) => "%" + b.toString(16).padStart(2, "0")).join(""));
      }
    };
  }
  const encode = (t) => Uint8Array.from(Array.from(t, (c) => c.charCodeAt(0)));
  const makePort = (chunks) => {
    const port = { written: [], options: null, closed: false, cancelled: false, wake: null };
    port.open = async (options) => { port.options = options; };
    port.close = async () => { port.closed = true; };
    port.writable = { getWriter: () => ({ write: async (b) => { port.written.push(Array.from(b)); }, releaseLock() {} }) };
    port.readable = { getReader: () => ({
      read: () => new Promise((resolve, reject) => {
        if (chunks[0] instanceof Error)
          reject(chunks.shift());
        else if (chunks.length > 0)
          resolve({ value: chunks.shift(), done: false });
        else
          port.wake = () => resolve({ value: undefined, done: true });
      }),
      cancel: async () => { port.cancelled = true; port.wake(); },
      releaseLock() {},
    }) };
    return port;
  };
  const settle = async () => { for (let k = 0; k < 20; k += 1) await null; };
  const { boardLink, boardFrame, boardTrace } = V;
  let got = "", ended = 0;
  // é falls across two chunks, and the board's CR LF comes as LF.
  let port = makePort([encode("1 \xc3"), encode("\xa9 ok\r\n")]);
  let link = await boardLink(port, (t) => { got += t; }, () => { ended += 1; });
  await settle();
  check("the link at the console's speed", port.options.baudRate === 115200, port.options);
  check("the link's text whole, no CR", got === "1 é ok\n", got);
  await link.send("1 .");
  check("a line ends with CR", port.written[0].join() === "49,32,46,13", port.written);
  await link.interrupt();
  check("an interrupt is Ctrl-C", port.written[1].join() === "3", port.written);
  check("the link stays open", !port.closed && ended === 0);
  await link.close();
  await settle();
  check("closing cancels and closes the port", port.cancelled && port.closed, port);
  check("closing is not an end", ended === 0, ended);
  // A board unplugged: the read ends, the page is told.
  port = makePort([]);
  link = await boardLink(port, () => {}, () => { ended += 1; });
  await settle();
  port.wake();
  await settle();
  check("a board unplugged ends the link", ended === 1 && port.closed, ended);
  // An error the port survives: the read goes on. One that takes the stream: the link ends.
  got = "";
  ended = 0;
  port = makePort([encode("a"), new Error("break"), encode("b")]);
  link = await boardLink(port, (t) => { got += t; }, () => { ended += 1; });
  await settle();
  check("a read goes on after an error the port survives", got === "ab" && ended === 0 && !port.closed, got);
  await link.close();
  await settle();
  check("closing after that error closes the port", port.closed && ended === 0);
  port = makePort([new Error("lost")]);
  const stream = port.readable, getReader = stream.getReader;
  let taken = false;
  stream.getReader = () => { taken = true; return getReader(); };
  Object.defineProperty(port, "readable", { get: () => (taken ? null : stream) });
  link = await boardLink(port, () => {}, () => { ended += 1; });
  await settle();
  check("an error that takes the stream ends the link", ended === 1 && port.closed, ended);
  // Frames apart from the text, across chunks; a word that prints their first byte.
  const frames = [];
  got = "";
  port = makePort([encode("a\x1Ep 12"), encode("3 \x1Fb\r\n"), encode("\x1Es 9547 700000 \r\n8 1 10 40 0 0 10000 w \r\n12 1 1 0 0 0 100000 bad stack empty\x1F")]);
  link = await boardLink(port, (t) => { got += t; }, () => {}, (f) => frames.push(f));
  await settle();
  check("the text without its frames", got === "ab\n", got);
  check("the pins of a frame", frames[0].pins === 123, frames[0]);
  check("the load of a frame", frames[1].load === 9547 && frames[1].bound === 700000, frames[1]);
  check("the slots of a frame", frames[1].slots[8].name === "w" && frames[1].slots[8].budget === 10000 &&
        frames[1].slots[8].error === "" && frames[1].slots[12].error === "stack empty" &&
        frames[1].slots[0].state === 0, frames[1].slots);
  await link.askPins();
  await link.askSlots();
  check("what asks for them", port.written.join("|") === "5|6", port.written);
  await link.close();
  await settle();
  got = "";
  port = makePort([encode("x\x1E" + "y".repeat(2100))]);
  link = await boardLink(port, (t) => { got += t; }, () => {});
  await settle();
  check("no frame end: the text kept", got.length === 2101 && got.startsWith("xy"), got.length);
  await link.close();
  await settle();
  // A 0x1E a word printed, before a real frame: its text kept, the frame read.
  frames.length = 0;
  got = "";
  port = makePort([encode("\x1E ok\r\n\x1Ep 32768 \x1F"), encode("\x1Enot a frame\x1F")]);
  link = await boardLink(port, (t) => { got += t; }, () => {}, (f) => frames.push(f));
  await settle();
  check("a stray 0x1E keeps its text", got === " ok\nnot a frame", got);
  check("the frame after a stray 0x1E", frames.length === 1 && frames[0].pins === 32768, frames);
  await link.close();
  await settle();
  check("a slot out of range is left out", boardFrame("s 1 2 \n99 1 0 0 0 0 0 w ").slots.length === 16);
  const evented = boardFrame("s 1 2 \n17 3 5 40 0 0 500 press ").slots;
  check("  a board's event shown, its slots then 20", evented.length === 20 && evented[17].name === "press" && evented[17].state === 3 &&
        evented[16].state === 0, evented[17]);
  check("a frame of another kind is none", boardFrame("x 1") === null);
  // Events anywhere: in the text, in a character, in a frame. A byte of 0x1C in one is its own.
  const events = [];
  frames.length = 0;
  got = "";
  const ev = (w) => String.fromCharCode(0x1C, w >> 16 & 255, w >> 8 & 255, w & 255);
  const W = 1 << 21 | 2 << 19 | 0x1C1C;
  port = makePort([encode("a" + ev(W) + "\xc3" + ev(5)), encode("\xa9\x1Ep " + ev(6 << 21) + "7 \x1F" + ev(0x1E1F1E).slice(0, 2)), encode(ev(0x1E1F1E).slice(2) + "b")]);
  link = await boardLink(port, (t) => { got += t; }, () => {}, (f) => frames.push(f), (e) => events.push(e));
  await settle();
  check("the text without its events", got === "aéb", got);
  check("the events, whole", events.join() === [W, 5, 6 << 21, 0x1E1F1E].join(), events);
  check("a frame with an event in it", frames.length === 1 && frames[0].pins === 7, frames);
  await link.trace(true);
  await link.trace(false);
  check("what asks for the trace", port.written.slice(-2).join("|") === "14|15", port.written);
  await link.close();
  await settle();
  // The time of events, across its 19 bits, either way.
  const tr = boardTrace();
  check("no event, no telemetry", tr.flush() === null);
  tr.add(0 << 21 | 1 << 19 | 0x7FFF0);
  tr.add(1 << 21 | 1 << 19 | 0x00010);
  tr.add(2 << 21 | 3 << 19 | 0x7FFFE);
  tr.add(3 << 21 | 0x00020);
  tr.add(4 << 21 | 0x00030);
  tr.add(5 << 21 | 0x00040);
  tr.add(6 << 21 | 0x00050);
  tr.add(7 << 21 | 0 << 19 | 0x00050);
  tr.add(7 << 21 | 1 << 19 | 0x00050);
  tr.add(7 << 21 | 2 << 19 | 0x00050);
  let m = tr.flush();
  const base = 0x7FFF0;
  check("the times unwrapped", m.trace[0] === base && m.trace[2] === base + 0x20 && m.trace[4] === base + 0xE, m.trace);
  check("the kinds as the timeline's", m.trace[1] === (1 | 1 << 8) && m.trace[3] === (2 | 1 << 8) && m.trace[5] === (2 | 3 << 8 | 1 << 16) &&
        m.trace[7] === 3 && m.trace[9] === 4 && m.trace[11] === 5, m.trace);
  check("an event's instance on its row, its end over or not", m.trace[13] === (1 | 4 << 8) && m.trace[15] === (2 | 4 << 8) &&
        m.trace[17] === (2 | 4 << 8 | 1 << 16), m.trace);
  check("a tick moves the clock alone", m.clock === base + 0x60, m.clock);
  m = tr.flush();
  check("nothing new, the clock kept", m.trace.length === 0 && m.clock === base + 0x60, m);
  const line = V.timeline(() => {});
  line.traced({ trace: [100, 1 | 1 << 8, 200, 5], clock: 200 });
  check("events lost end what was open", line.instances.length === 1 && line.instances[0].end === 200, line.instances);
  // On a board, a line runs beside the tasks, which neither end nor interrupt it.
  const beside = V.timeline(() => {});
  beside.traced({ board: true, clock: 500, trace: [100, 1 | 3 << 8, 150, 3, 200, 1, 250, 4, 300, 2, 400, 2 | 3 << 8 | 1 << 16] });
  const rowOf = (r) => beside.instances.find((i) => i.row === r);
  check("a line beside the tasks", rowOf(5).start === 150 && rowOf(5).end === 250 && rowOf(5).runs.length === 1, rowOf(5));
  check("the tasks as they ran", rowOf(3).end === 400 && rowOf(3).over && rowOf(0).end === 300, beside.instances);
  // The tour on a board: a line once the one before ended and the slots came back after it.
  const typed = [], shown = [], ends = [];
  let asked = 0;
  const tour = V.boardTour({ send: (l) => typed.push(l), askSlots: () => { asked += 1; },
    print: (t) => shown.push(t), line: (said) => ends.push(said), done: (failed) => ends.push(failed) });
  tour.add("setup", true, true);
  tour.add("' w 10 every", true, false);
  tour.add("200 ms {w} promote", true, false);
  check("the tour's first line alone", typed.length === 1 && tour.busy(), typed);
  tour.slots([]);
  check("slots from before it move nothing", typed.length === 1, typed);
  tour.text("setup ok");
  tour.slots([]);
  check("a line not ended holds the next", typed.length === 1 && asked === 1, typed);
  tour.text("\n");
  check("a quiet line unseen", shown.length === 0, shown);
  tour.slots([]);
  check("the next line after them", typed[1] === "' w 10 every", typed);
  tour.text("' w 10 every slot 4  ok\n");
  check("a line shown, the slots asked after each", asked === 2 && shown.join("") === "' w 10 every slot 4  ok\n", shown);
  const held = [{ state: 0 }, { state: 0 }, { state: 0 }, { state: 0 }, { state: 1, name: "w" }];
  tour.slots(held);
  check("a slot read from what came back", typed[2] === "200 ms 4 promote", typed);
  tour.add("not sent", true, false);
  tour.text("200 ms 4 promote  promote bad argument\n");
  tour.slots(held);
  check("a failure drops the rest", typed.length === 3 && ends[ends.length - 1] === true && !tour.busy(), ends);
  // What a slot prints comes before the line's end, its lines too.
  const talks = [], talkDone = [];
  const talker = V.boardTour({ send: (l) => talks.push(l), askSlots: () => {}, print: () => {}, line: () => {}, done: (f) => talkDone.push(f) });
  talker.add("first", true, true);
  talker.add("second", true, false);
  talker.text("fi\nhi\nrst ok\n");
  talker.slots([]);
  talker.text("second ok\n");
  talker.slots([]);
  check("a slot that prints fails no line", talks.length === 2 && talkDone[0] === false, talkDone);
  const typing = V.boardTour({ send: (l) => typed.push(l), askSlots: () => {}, print: () => {}, line: () => {}, done: () => {} });
  check("no tour, not busy", !typing.busy(), "");
  const clean = V.timeline(() => {});
  clean.traced({ board: true, clock: 500, trace: [100, 1 | 3 << 8, 150, 3] });
  clean.fresh();
  clean.traced({ board: true, clock: 900, trace: [800, 2 | 3 << 8, 850, 1] });
  check("a fresh view holds nothing of what ran", clean.instances.length === 1 && clean.instances[0].start === 850, clean.instances);
  const failing = makePort([]);
  failing.open = async () => { throw new Error("busy"); };
  let fault = "";
  try { await boardLink(failing, () => {}, () => {}); } catch (e) { fault = e.message; }
  check("a port that cannot open says why", fault === "busy", fault);
  await bluetoothChecks(encode, settle);
}

// bluetoothLink, on a fake Pico W: its Nordic UART service, what it notifies, what is
// written to it, and how it ends.
async function bluetoothChecks(encode, settle) {
  const { bluetoothLink, UART_SERVICE } = V;
  const makeDevice = (failNotify, failWrite) => {
    const device = { writes: [], tried: 0, busy: 0, overlapped: false, disconnected: 0, listeners: {}, service: null };
    const tx = { listener: null,
      addEventListener: (name, f) => { tx.listener = f; },
      removeEventListener: (name, f) => { if (tx.listener === f) tx.listener = null; },
      startNotifications: async () => { if (failNotify) throw new Error("GATT operation failed"); } };
    const rx = { writeValueWithoutResponse: async (bytes) => {
      device.busy += 1;
      device.overlapped = device.overlapped || device.busy > 1;
      await null;
      device.busy -= 1;
      device.tried += 1;
      if (device.tried === failWrite)
        throw new Error("GATT operation failed");
      device.writes.push(Array.from(bytes));
    } };
    device.tx = tx;
    device.notify = (text) => {
      const b = encode(text);
      tx.listener({ target: { value: new DataView(b.buffer) } });
    };
    device.addEventListener = (name, f) => { device.listeners[name] = f; };
    device.removeEventListener = (name, f) => { if (device.listeners[name] === f) delete device.listeners[name]; };
    device.gatt = {
      connect: async () => ({ getPrimaryService: async (uuid) => {
        device.service = uuid;
        return { getCharacteristic: async (uuid) => (uuid.startsWith("6e400002") ? rx : tx) };
      } }),
      disconnect: () => {
        device.disconnected += 1;
        if (device.listeners.gattserverdisconnected)
          device.listeners.gattserverdisconnected();
      },
    };
    return device;
  };
  let got = "", ended = 0;
  let device = makeDevice(false);
  let link = await bluetoothLink(device, (t) => { got += t; }, () => { ended += 1; });
  check("Bluetooth: the Nordic UART service", device.service === UART_SERVICE, device.service);
  device.notify("1 ok\r\n");
  check("Bluetooth: what the board notifies is text", got === "1 ok\n", got);
  const line = ": blink  1 15 lshift toggle ; ' blink 100 every";
  link.send(line);
  await link.interrupt();
  await settle();
  check("Bluetooth: no write over 20 bytes", device.writes.every((w) => w.length <= 20), device.writes);
  check("Bluetooth: a line whole, in order, then Ctrl-C",
        device.writes.flat().join() === Array.from(encode(line + "\r")).concat([3]).join(), device.writes);
  check("Bluetooth: one write at a time", !device.overlapped, "");
  await link.close();
  check("Bluetooth: closing disconnects, and is not an end", device.disconnected === 1 && ended === 0, ended);
  check("Bluetooth: closing lets go of the device", !device.listeners.gattserverdisconnected && device.tx.listener === null, "");
  device = makeDevice(false);
  link = await bluetoothLink(device, () => {}, () => { ended += 1; });
  link.trace(false);
  await link.close();
  check("Bluetooth: closing sends what was written before", device.writes.flat().join() === "15" &&
        device.disconnected === 1 && ended === 0, device.writes);
  device = makeDevice(false);
  const older = await bluetoothLink(device, () => {}, () => { ended += 1; });
  link = await bluetoothLink(device, () => {}, () => { ended += 1; });
  await older.close();
  check("Bluetooth: an older link closed leaves a newer one be", device.disconnected === 0 && ended === 0 &&
        device.listeners.gattserverdisconnected !== undefined, device.disconnected);
  await link.close();
  device = makeDevice(false, 2);
  const stale = await bluetoothLink(device, () => {}, () => { ended += 1; });
  link = await bluetoothLink(device, () => {}, () => { ended += 1; });
  stale.send(line);
  await settle();
  check("Bluetooth: an older link's write refused leaves a newer one be", device.disconnected === 0, device.disconnected);
  await link.close();
  ended = 0;
  device = makeDevice(false);
  link = await bluetoothLink(device, () => {}, () => { ended += 1; });
  device.listeners.gattserverdisconnected();
  check("Bluetooth: the board gone ends the link", ended === 1, ended);
  check("Bluetooth: the end lets go of the device", !device.listeners.gattserverdisconnected && device.tx.listener === null, "");
  ended = 0;
  device = makeDevice(false, 2);
  link = await bluetoothLink(device, () => {}, () => { ended += 1; });
  link.send(line);
  await settle();
  check("Bluetooth: a write refused, no more of the line sent", device.writes.length === 1, device.writes);
  check("Bluetooth: a write refused ends the link", ended === 1 && device.disconnected === 1, ended);
  ended = 0;
  device = makeDevice(true);
  let fault = "";
  try { await bluetoothLink(device, () => {}, () => { ended += 1; }); } catch (e) { fault = e.message; }
  check("Bluetooth: a failure says why", fault === "GATT operation failed", fault);
  check("Bluetooth: a failure lets the board go, and is not an end", device.disconnected === 1 && ended === 0, ended);
  check("Bluetooth: a failure lets go of what it notifies", device.tx.listener === null, "");
  device = makeDevice(false);
  device.gatt.connect = () => new Promise(() => {});
  fault = "";
  try { await bluetoothLink(device, () => {}, () => { ended += 1; }, undefined, undefined, 20); } catch (e) { fault = e.slow; }
  check("Bluetooth: a connection that never comes is given up, the page told why", fault === true && device.disconnected === 1 && ended === 0, fault);
}

// boardAsking: the pins every 50 ms and the slots every 500 ms, with no second request
// before the answer. Over Bluetooth, the board sends its pins by itself, and they answer
// nothing.
function askingChecks() {
  const run = (pushesPins, frames) => {
    const asked = [];
    const asking = V.boardAsking({ pushesPins, askPins: () => asked.push("p"), askSlots: () => asked.push("s") });
    for (let i = 0; i < 20; i++) {
      asking.tick();
      for (const f of frames(asked))
        asking.frame(f);
    }
    return asked.join("");
  };
  const answering = (asked) => { const n = asked.n || 0; asked.n = asked.length; return asked.slice(n).map((a) => a === "s" ? { slots: [] } : { pins: 0 }); };
  check("asking: the pins each tick, the slots each 10th", run(false, answering) === "pppppppppsppppppppps", run(false, answering));
  check("asking: none again before the answer", run(false, () => []) === "p", run(false, () => []));
  check("asking: over Bluetooth, the slots alone", run(true, answering) === "ss", run(true, answering));
  check("asking: over Bluetooth, pins told answer no asking", run(true, (asked) => [{ pins: asked.length }]) === "s",
        run(true, (asked) => [{ pins: asked.length }]));
}
askingChecks();

told();
check("the nesting of the tasks whole to the end", broken === 0, broken);

boardLinkChecks().catch((e) => check("the link's checks ran", false, String(e))).then(() => {
  say(failures === 0 ? "all passed" : failures + " FAILED");
  if (failures !== 0) {
    if (node)
      process.exit(1);
    else
      quit(1);
  }
});
