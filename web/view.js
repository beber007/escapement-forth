// Copyright (c) 2026 Bertrand Hurst. All rights reserved.
// Escapement Forth - a Forth console beside the Escapement real-time OS.
// Distributed under the terms of LICENSE at the root of this repository.
//
// view.js: What the page makes of what the worker sends, apart from the drawing, so that
// test/test_web.js runs it as the page does: the timeline, the lines of the tour, the
// times and shares as the page writes them.

const ZOOM = 20000, SHORT = 200000, LONG = 1000000;   // us of the timeline's views
const WINDOWS = [ZOOM, 50000, 100000, SHORT, 500000, LONG, 2000000, 5000000, 10000000];
const KEPT = 10 * LONG;                 // us of instances kept behind the clock

// timeline: What the kernel ran, from the trace: each instance of a task, the runs of it
// between the tasks that preempted it, the row 4 the events' and 5 the console's lines. frozen, if not null,
// the clock the view stops at, and stopped the clock it stopped at, scrolled back from;
// onFreeze called when the view stops by itself. held, if not null, the clock the view
// stays at while the pointer is over it, the page's Pause and its note left as they are.
function timeline(onFreeze) {
  const view = { window: SHORT, instances: [], clock: 0, frozen: null, stopped: null, freezeRow: null, held: null };
  let nested = [], base = 0, lastRaw = -1, line = null;

  // unwrap: The kernel's clock counts modulo 2^30.
  function unwrap(raw) {
    if (lastRaw >= 0 && raw < lastRaw && lastRaw - raw > 0x20000000)
      base += 0x40000000;
    lastRaw = raw;
    return base + raw;
  }

  function begin(row, t) {
    const below = nested[nested.length - 1];
    if (below)
      below.runs[below.runs.length - 1][1] = t;
    const instance = { row, start: t, end: null, over: false, runs: [[t, null]] };
    nested.push(instance);
    view.instances.push(instance);
  }

  // freezeRow: The row whose next instance of 20 ms or more, once ended, the view stops
  // on: the task runs each period, its slots empty or not yet bound too.
  function end(row, t, over) {
    let instance;
    while ((instance = nested.pop()) !== undefined) {
      instance.runs[instance.runs.length - 1][1] = t;
      instance.end = t;
      if (instance.row === row)
        break;
    }
    if (instance === undefined)
      return;
    instance.over = over;
    if (row === view.freezeRow && view.frozen === null && t - instance.start >= 20000) {
      view.freezeRow = null;
      view.window = SHORT;
      view.frozen = view.stopped = t + Math.min(20000, SHORT - (t - instance.start));
      onFreeze();
    }
    const below = nested[nested.length - 1];
    if (below)
      below.runs.push([t, null]);
  }

  // traced: A message of telemetry. Kept: the instances of the last KEPT us, and those of
  // the KEPT us before where the view stopped or is held, to be scrolled back through.
  view.traced = (m) => {
    for (let k = 0; k < m.trace.length; k += 2) {
      const t = unwrap(m.trace[k]), kind = m.trace[k + 1] & 0xff;
      const period = (m.trace[k + 1] >> 8) & 0xff, over = ((m.trace[k + 1] >> 16) & 1) === 1;
      if (kind === 1)
        begin(period, t);
      else if (kind === 2)
        end(period, t, over);
      else if (kind === 3 && m.board) {   // on its own core: nothing interrupts a line
        line = { row: 5, start: t, end: null, over: false, runs: [[t, null]] };
        view.instances.push(line);
      }
      else if (kind === 4 && m.board) {
        if (line !== null) {
          line.runs[0][1] = line.end = t;
          line = null;
        }
      }
      else if (kind === 3)
        begin(5, t);
      else if (kind === 4)
        end(5, t, false);
      else if (kind === 5) {   // events lost: what was open will not end
        while (nested.length > 0)
          end(nested[0].row, t, false);
      }
    }
    view.clock = Math.max(view.clock, unwrap(m.clock));
    const near = (i, at, behind) => at !== null && i.start <= at && i.end >= at - behind;
    view.instances = view.instances.filter((i) => i.end === null || i.end >= view.clock - KEPT ||
                                                  near(i, view.stopped, KEPT) || near(i, view.held, KEPT));
  };

  // pause: The view stopped where it is, or let go.
  view.pause = () => {
    view.frozen = view.stopped = view.frozen === null ? view.edge() : null;
    view.freezeRow = null;
  };

  // zoom: The view's scale steps of WINDOWS finer or wider, within them; stopped, about
  // the clock at if not undefined, that time staying where it is drawn.
  view.zoom = (steps, at) => {
    const was = view.window, k = Math.max(0, Math.min(WINDOWS.length - 1, WINDOWS.indexOf(was) + steps));
    view.window = WINDOWS[k];
    if (view.frozen !== null) {
      if (at !== undefined)
        view.frozen = at + (view.frozen - at) * view.window / was;
      view.scroll(0);
    }
  };

  // scroll: The view stopped where it is, then moved dt us, within the KEPT us before it
  // stopped and what is kept of them.
  view.scroll = (dt) => {
    if (view.frozen === null)
      view.pause();
    const first = view.instances.length > 0 ? view.instances[0].start : view.stopped;
    const earliest = Math.min(view.stopped, Math.max(view.stopped - KEPT, first) + view.window);
    view.frozen = Math.max(earliest, Math.min(view.stopped, view.frozen + dt));
  };

  // watch: The view let go, to stop on the next long instance of row if not undefined.
  view.watch = (row) => {
    view.frozen = view.stopped = null;
    view.freezeRow = row === undefined ? null : row;
  };

  // reset: The view of a Forth started anew.
  view.reset = () => {
    view.instances = [];
    view.clock = 0;
    view.frozen = view.stopped = view.freezeRow = view.held = null;
    view.window = SHORT;
    nested = [];
    line = null;
    base = 0;
    lastRaw = -1;
  };

  // fresh: The runs so far left out, the clock going on.
  view.fresh = () => {
    view.instances = [];
    view.frozen = view.stopped = view.freezeRow = view.held = null;
    nested = [];
    line = null;
  };

  // edge: The clock at the view's right edge.
  view.edge = () => view.frozen !== null ? view.frozen : view.held !== null ? view.held : view.clock;

  return view;
}

// hit: The instance of row drawn between left and right nearest t, running, waiting or
// within slack us of it, null if none: at 200 ms across, a pixel holds 250 us, and a run
// of the 1 ms task a few.
function hit(instances, row, t, slack, left, right) {
  let best = null, gap = slack;
  for (const i of instances) {
    if (i.row !== row || i.start > right || (i.end !== null && i.end < left))
      continue;
    const d = t < i.start ? i.start - t : i.end !== null && t > i.end ? t - i.end : 0;
    if (d <= gap) {
      best = i;
      gap = d;
    }
  }
  return best;
}

// rowNames: For each period, then the events, the names of the words bound in its slots, "" for none.
function rowNames(pool) {
  const names = [];
  for (let p = 0; p < 5; p += 1)
    names.push(pool.slice(p * 4, p * 4 + 4).filter((e) => e.state !== 0).map((e) => e.name).join(" "));
  return names;
}

// resolve: A line of the tour, {name} the slot of the word of that name in pool; null if
// no slot has that name, the line then left out.
function resolve(line, pool) {
  let skip = false;
  const resolved = line.replace(/\{(\w+)\}/g, (_, name) => {
    const i = pool.findIndex((e) => e.state !== 0 && e.name === name);
    skip = skip || i < 0;
    return String(i);
  });
  return skip ? null : resolved;
}

// pending: The next line of queue to send, typed as it was or of the tour resolved, and
// whether of the tour and shown or not; null if none.
function pending(queue, pool) {
  while (queue.length > 0) {
    const item = queue.shift(), line = item.tour ? resolve(item.line, pool) : item.line;
    if (line !== null)
      return { line, tour: item.tour, quiet: item.quiet === true, paste: item.paste || false,
               ...(item.at ? { at: item.at } : {}) };
  }
  return null;
}

// grainOf: The step of the clock now reads, in us: the smallest of a few changes read one
// after another, the first left out, its reading begun in the middle of a step.
function grainOf(now) {
  let last = now(), smallest = Infinity;
  for (let changes = 0, k = 0; changes < 6 && k < 100000000; k += 1) {
    const t = now();
    if (t !== last) {
      if (changes > 0)
        smallest = Math.min(smallest, t - last);
      changes += 1;
      last = t;
    }
  }
  return Math.round(smallest * 1000);
}

// coarse: Whether a clock of that step, in us, is too coarse for the kernel, as where the
// browser guards privacy (Firefox's resistFingerprinting, 16.7 ms): a run of a slot of
// 10 ms then takes a step, past its period, and the console is never run again.
function coarse(grain) {
  return !(grain <= 1000);
}

// boardFrame: A frame of the board's console, as the page's own worker says it.
function boardFrame(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  const head = lines[0].split(" ");
  if (head[0] === "p")
    return { pins: Number(head[1]) >>> 0 };
  if (head[0] !== "s")
    return null;
  // The events' four too, once a word is bound to one: a board of before has none.
  const free = () => ({ state: 0, error: "", name: "", runs: 0, max: 0, over: 0, wcet: 0, budget: 0 });
  const evented = lines.slice(1).some((l) => { const n = parseInt(l, 10); return n >= 16 && n < 20; });
  const slots = Array.from({ length: evented ? 20 : 16 }, free);
  for (const line of lines.slice(1)) {
    const f = line.split(" ");
    const n = (k) => Number(f[k]) >>> 0;
    if (n(0) < slots.length)
      slots[n(0)] = { state: n(1), runs: n(2), max: n(3), over: n(4), wcet: n(5), budget: n(6),
                      name: f[7], error: f.slice(8).join(" ") };
  }
  return { load: Number(head[1]), bound: Number(head[2]), slots };
}

// boardTour: The tour's lines to a board's console, as the worker takes them on the page's
// Forth, each asking the slots after it: the console answers once the line has run, so that
// says the line ended, however much the slots printed, and gives the next line's {name}.
// A line that failed drops the tour's rest.
// The line or what it asks may be lost, the board reset or a byte dropped. tick, at each of
// ask's, asks again after LATE ticks, then twice as long each time.
const LATE = 100;
function boardTour(to) {
  const queue = [];
  let sent = null, said = "", failed = false, pool = [];
  // asked: How many times the slots were for the line under way; stale: how many of those
  // answers are still to come once it has ended; sure: whether an answer ends it, whatever
  // was said, being that of a request made long after it, "late", or after a Ctrl-C, "cut".
  let asked = 0, stale = 0, sure = null, ticks = 0, late = LATE;
  function ask() {
    asked += 1;
    to.askSlots();
  }
  function next() {
    const item = pending(queue, pool);
    sent = item;
    if (item === null) {
      to.done(failed);
      failed = false;
      return;
    }
    said = "";
    asked = ticks = 0;
    late = LATE;
    sure = null;
    to.send(item.line);
    ask();
  }
  return {
    busy: () => sent !== null,
    tick: () => {
      ticks += 1;
      if (sent === null || ticks < late)
        return;
      late *= 2;
      ticks = 0;
      sure = sure || "late";
      ask();
    },
    add: (line, tour, quiet, paste, at) => {
      queue.push({ line, tour, quiet, paste: paste || false, at });
      if (sent === null)
        next();
    },
    // Ctrl-C: a paste left out at once, as a line with no word to stop answers without a
    // word of it. The slots asked again, for a typed line too: an ask lost would hold it
    // until tick. stopped told whether lines not of the editor were left out, "paste" or
    // "typed". With all, for Stop, the lines typed and not sent yet are left out too.
    interrupt: (all) => {
      const had = leave(queue, all);
      if (sent !== null && sent.paste)
        had.push(sent);
      if (sent !== null && !sent.tour) {
        sure = "cut";
        ask();
      }
      if (had.length > 0)
        to.stopped(undefined, undefined, had.some((item) => item.paste && !item.at) ? "paste" : had.some((item) => !item.at) ? "typed" : null);
      if (sent !== null)
        sent.paste = false;
    },
    text: (text) => {
      if (sent === null || !sent.quiet)
        to.print(text);
      if (sent !== null)
        said += text;
    },
    slots: (slots) => {
      pool = slots;
      const over = answered(said) || said.split("\n").some((l) => FAILED.test(l));
      // The answer of a request for the line before: it comes ahead of this one's echo.
      if (stale > 0 && (sent === null || !over)) {
        stale -= 1;
        return;
      }
      // Slots from before the line come with nothing of its end yet, but perhaps with what a
      // slot printed.
      if (sent === null || sure === null && !over)
        return;
      // Asked long before with nothing said, the others are lost.
      stale = said === "" && sure === "late" ? 0 : asked - 1;
      // The board's echo apart, as the page's Forth says it.
      const answer = said.startsWith(sent.line) ? said.slice(sent.line.length) : said;
      if (sent.tour && !answered(said)) {
        failed = true;
        abandon(queue, "tour");
        if (sent.quiet)
          to.print(said);
      }
      else if (sent.paste && !answered(said)) {
        abandon(queue, "paste", sent.paste);
        to.stopped(sent.at, answer);
      }
      else if (sent.at)
        to.ended(sent.at);
      to.line(said);
      next();
    },
  };
}

// boardTrace: The board's events (pico/console.c) as the worker's telemetry for timeline.
// Their time is 19 bits of us: read against the last, either way. flush gives what came
// since the last time, or null.
function boardTrace() {
  const KINDS = { 0: 1, 1: 2, 2: 2, 4: 3, 5: 4, 6: 5 };
  let last = null, trace = [];
  return {
    add(event) {
      const raw = event & 0x7FFFF, kind = (event >>> 21) & 7, period = (event >>> 19) & 3;
      last = last === null ? raw : (last + ((raw - last + 0x40000) & 0x7FFFF) - 0x40000) & 0x3FFFFFFF;
      if (kind === 7)   // an event's instance: what it tells where the others have their period
        trace.push(last, (period === 0 ? 1 : 2) | 4 << 8 | (period === 2 ? 1 : 0) << 16);
      else if (KINDS[kind] !== undefined)
        trace.push(last, KINDS[kind] | (kind === 4 || kind === 5 || kind === 6 ? 0 : period) << 8 | (kind === 2 ? 1 : 0) << 16);
    },
    flush() {
      if (last === null)
        return null;
      const m = { trace, clock: last, board: true };
      trace = [];
      return m;
    },
  };
}

// boardStream: Splits what the board's console sends, as it comes. onText gets what it
// prints, onFrame gets its answers (pico/console.c), and onEvent gets the trace's events.
// It works the same over a serial port or Bluetooth.
function boardStream(onText, onFrame, onEvent) {
  const decoder = new TextDecoder(), framed = new TextDecoder();
  // The console's text, with its frames (pico/console.c) taken out. What a word printed
  // that looks like one, cut short or of no kind, stays text.
  let frame = null;
  const say = (bytes) => {
    const text = decoder.decode(bytes, { stream: true }).replace(/\r/g, "");
    if (text !== "")
      onText(text);
  };
  let event = null;
  return (bytes) => {
    let text = [];
    const flush = () => {
      if (text.length > 0)
        say(Uint8Array.from(text));
      text = [];
    };
    for (const b of bytes) {
      if (event !== null) {   // anywhere, a frame or a character cut in two
        event.push(b);
        if (event.length === 3) {
          onEvent(event[0] << 16 | event[1] << 8 | event[2]);
          event = null;
        }
      }
      else if (b === 0x1C)
        event = [];
      else if (frame !== null) {
        if (b === 0x1F) {
          const parsed = boardFrame(framed.decode(Uint8Array.from(frame)));
          if (parsed === null)
            say(Uint8Array.from(frame));
          else
            onFrame(parsed);
          frame = null;
        }
        else if (b === 0x1E) {   // the console sends a frame whole: the first was a word's
          say(Uint8Array.from(frame));
          frame = [];
        }
        else if (frame.length >= 2048) {
          say(Uint8Array.from(frame));
          frame = null;
          text.push(b);
        }
        else
          frame.push(b);
      }
      else if (b === 0x1E) {
        flush();
        frame = [];
      }
      else
        text.push(b);
    }
    flush();
  };
}

// boardCommands: The commands the page sends the console. They go through write, which
// takes bytes.
function boardCommands(write) {
  const encoder = new TextEncoder();
  return {
    send: (line) => write(encoder.encode(line + "\r")),
    interrupt: () => write(Uint8Array.of(3)),
    askPins: () => write(Uint8Array.of(5)),
    askSlots: () => write(Uint8Array.of(6)),
    trace: (on) => write(Uint8Array.of(on ? 14 : 15)),
  };
}

// boardAsking: What the page asks the board through link, at each tick of ask. It asks for
// the pins, or for the slots every 10th time. It asks nothing more until the last request
// is answered: more requests would fill the console's ring. After 100 ticks with no
// answer, it asks again in case. Over Bluetooth, the board sends its pins by itself
// (TellPins, console.c). The page then asks only for the slots, and pins sent unasked
// answer nothing.
function boardAsking(link) {
  let answered = true, unanswered = 0, asks = 0;
  return {
    tick: () => {
      unanswered += 1;
      if (!answered && unanswered < 100)
        return;
      asks += 1;
      if (link.pushesPins && asks % 10 !== 0)
        return;
      answered = false;
      unanswered = 0;
      if (asks % 10 === 0)
        link.askSlots();
      else
        link.askPins();
    },
    frame: (frame) => {
      if (frame.slots || !link.pushesPins)
        answered = true;
    },
  };
}

// boardLink: A serial port (Web Serial) opened on the board's console: onText gets what it
// prints, onEnd is told if the port ends by itself, the board unplugged.
async function boardLink(port, onText, onEnd, onFrame = () => {}, onEvent = () => {}) {
  await port.open({ baudRate: 115200 });
  const writer = port.writable.getWriter();
  let reader = null, closing = false;
  const onBytes = boardStream(onText, onFrame, onEvent);
  const closed = (async () => {
    // An error the port survives, a break or a framing error, gives a new stream; one it
    // does not, the board unplugged, leaves none.
    while (!closing && port.readable !== null) {
      reader = port.readable.getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) {
            closing = closing || "ended";
            break;
          }
          onBytes(value);
        }
      } catch (e) {
        // Round again, if a stream is left.
      }
      reader.releaseLock();
    }
    writer.releaseLock();
    try {
      await port.close();
    } catch (e) {
      // Already gone.
    }
    if (closing !== true)
      onEnd();
  })();
  const write = (bytes) => writer.write(bytes).catch(() => {});
  return {
    ...boardCommands(write),
    // close resolves once the port is closed: opening it again before that would fail.
    close: () => {
      closing = true;
      return (reader === null ? Promise.resolve() : reader.cancel().catch(() => {})).then(() => closed);
    },
  };
}

// The Nordic UART service of the Pico W's console (pico/radio/console.gatt). The board
// reads the bytes written to RX. It sends its output as notifications on TX.
const UART_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const UART_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const UART_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const UART_CHUNK = 20;   // what any connection takes in one write: the smallest MTU minus 3

// bluetoothLink: Opens the console of a Pico W over Bluetooth LE (Web Bluetooth), as
// boardLink opens a serial port's. onEnd is told if the connection ends by itself, when the
// board is out of reach or reset. Writes go one after the other, a chunk at a time: a long
// line is not cut short, and lines keep their order.
// A connection may never finish when the board is barely in reach. It is given up after
// wait ms: otherwise the page would wait for it forever.
async function bluetoothLink(device, onText, onEnd, onFrame = () => {}, onEvent = () => {}, wait = 20000) {
  const opening = (async () =>
    bluetoothOpened(device, await device.gatt.connect(), onText, onEnd, onFrame, onEvent))();
  let timer;
  const given = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("no answer in " + wait / 1000 + " s"),
      { slow: true })), wait);
  });
  try {
    return await Promise.race([opening, given]);
  } catch (e) {
    opening.then((link) => link.close(), () => {});   // close one that comes too late
    device.gatt.disconnect();   // or the board, which takes one connection, stays taken
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// bluetoothOpened: The rest of bluetoothLink, once connected. onEnd is told only once the
// link is open: the caller handles a failure before that.
async function bluetoothOpened(device, server, onText, onEnd, onFrame, onEvent) {
  const service = await server.getPrimaryService(UART_SERVICE);
  const rx = await service.getCharacteristic(UART_RX), tx = await service.getCharacteristic(UART_TX);
  const onBytes = boardStream(onText, onFrame, onEvent);
  let closing = false, leaving = false, queue = Promise.resolve();
  // The browser gives the same device to each connection. This connection owns it until a
  // newer one takes it. An older connection that closes late must then leave it alone.
  const owner = {};
  device.escapementOwner = owner;
  const notified = (e) =>
    onBytes(new Uint8Array(e.target.value.buffer, e.target.value.byteOffset, e.target.value.byteLength));
  tx.addEventListener("characteristicvaluechanged", notified);
  try {
    await tx.startNotifications();
  } catch (e) {
    tx.removeEventListener("characteristicvaluechanged", notified);
    throw e;
  }
  // The browser gives the same device and characteristics to each connection: the
  // listeners must go with this connection.
  // release: Removes the listeners this connection put on the device and its
  // characteristic.
  const release = () => {
    device.removeEventListener("gattserverdisconnected", ended);
    tx.removeEventListener("characteristicvaluechanged", notified);
  };
  const ended = () => {
    release();
    if (!closing && !leaving)
      onEnd();
    closing = true;
  };
  device.addEventListener("gattserverdisconnected", ended);
  const write = (bytes) => {
    if (leaving)
      return queue;
    for (let i = 0; i < bytes.length; i += UART_CHUNK) {
      const chunk = bytes.slice(i, i + UART_CHUNK);
      queue = queue.then(() => closing ? undefined : rx.writeValueWithoutResponse(chunk)).catch(() => {
        // A line with a chunk missing would still run on the board: the link is given up
        // instead.
        if (!closing) {
          ended();
          if (device.escapementOwner === owner)
            device.gatt.disconnect();
        }
      });
    }
    return queue;
  };
  return {
    ...boardCommands(write),
    pushesPins: true,
    // What was written before goes out first, such as the trace(false) sent just before.
    // Nothing goes out after.
    close: () => {
      const last = queue;
      leaving = true;
      return last.then(() => {
        closing = true;
        release();
        if (device.escapementOwner === owner)
          device.gatt.disconnect();
      });
    },
  };
}

// full: What a line's output says full: "dictionary", which a Restart empties, "period",
// whose slots stop frees, "processor", which stop makes room in, or null.
function full(text) {
  return /dictionary full/.test(text) ? "dictionary" : /period full/.test(text) ? "period" :
         /processor full/.test(text) ? "processor" : null;
}

// answered: Whether a line's output says ok, or compiled inside a definition, as the console
// ends a line it took; what the slots printed meanwhile follows it. A line that prints an
// ok of its own and then fails says its error after it; a slot that prints what ends as an
// error does is then taken for one.
function answered(text) {
  let ok = false;
  for (const l of text.split("\n").slice(0, -1))
    ok = !FAILED.test(l) && (ok || /(^|\s)(ok|compiled)$/.test(l));
  return ok;
}

// FAILED: The end of the line a console says an error by (ForthInterpret, src/forth.c).
const FAILED = / (\?|aborted|thrown -?\d+|(return )?stack (empty|full)|division by zero|(dictionary|period|processor) full|compile only|name (expected|too long)|unbalanced control|bad (argument|address)|stalled|inside a definition|over budget|interrupted|not stored)$/;

// failedLine: The line of said, what a line that failed printed, that says the error: on a
// board, what the slots printed meanwhile may follow it.
function failedLine(said) {
  const lines = said.trim().split("\n").map((l) => l.trim());
  return lines.filter((l) => FAILED.test(" " + l)).pop() || lines[lines.length - 1];
}

// pasteLines: A pasted text as the lines the console takes: no empty one, and spaces for the
// control bytes, a tab as much as a Ctrl-C the board would obey. tooLong: the number in the
// text of the first line past limit bytes, or 0.
function pasteLines(text, limit) {
  const bytes = (l) => Array.from(l).reduce((n, c) => {
    const code = c.codePointAt(0);
    return n + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4);
  }, 0);
  const lines = text.split(/\r\n|\r|\n/).map((l) => l.replace(/[\x00-\x1f\x7f]/g, " "));
  const kept = lines.filter((l) => l.trim() !== "");
  const long = lines.findIndex((l) => l.trim() !== "" && bytes(l) > limit);
  return { lines: kept, tooLong: long + 1 };
}

// numbered: The lines of text as pasteLines gives them, each with its number, the first of
// text being first. tooLong: the number of the first past limit bytes, or 0.
function numbered(text, first, limit) {
  const lines = [];
  for (const [k, l] of text.split(/\r\n|\r|\n/).entries()) {
    const one = pasteLines(l, limit);
    if (one.tooLong !== 0)
      return { lines: [], tooLong: first + k };
    lines.push(...one.lines.map((line) => ({ line, at: first + k })));
  }
  return { lines, tooLong: 0 };
}

// abandon: The lines of one kind left in queue, "tour" or "paste", left out: each fails
// alone. With run, those of that paste only, item.paste saying which.
function abandon(queue, kind, run) {
  const kept = queue.filter((item) => run === undefined ? !item[kind] : item[kind] !== run);
  queue.length = 0;
  queue.push(...kept);
}

// leave: The lines of pastes left in queue left out, and with all those typed; given back.
function leave(queue, all) {
  const goes = (item) => item.paste || all === true && !item.tour && !item.quiet;
  const gone = queue.filter(goes), kept = queue.filter((item) => !goes(item));
  queue.length = 0;
  queue.push(...kept);
  return gone;
}

// time: us as the page writes it, to the us: rounded, a run over its budget was written
// as the budget, and a worst case admitted above it.
function time(us, lang) {
  return us < 1000 ? us + " µs" : decimal(String(us / 1000), lang) + " ms";
}

// count: A count as a slot of the pool writes it, which has room for few digits.
function count(n) {
  return n < 1000 ? String(n) : Math.floor(n / 1000) + "k";
}

// span: us as the axis and the scale write it: from 1 s, in s.
function span(us, lang) {
  return us < 1000000 ? time(us, lang) : decimal(String(us / 1000000), lang) + " s";
}

function share(ppm, lang) {
  return decimal((Math.ceil(ppm / 1000) / 10).toFixed(1), lang) + (lang === "fr" ? " %" : "%");
}

function decimal(text, lang) {
  return lang === "fr" ? text.replace(".", ",") : text;
}
