#!/bin/sh
# Copyright (c) 2026 Bertrand Hurst. All rights reserved.
# Escapement Forth - a Forth console beside the Escapement real-time OS.
# Distributed under the terms of LICENSE at the root of this repository.
#
# check_page.sh: The page of build/ loaded in a headless Chrome, in English and in French:
# no error of its scripts, the Forth ready, the tour's first step written: test_web.js
# parses the page's script but does not run it, and a page that parses may still fail
# as it runs. In real time: Chrome's virtual time moves its clock in leaps, which the
# page takes for a clock too coarse. A copy of the page says, after SETTLE s, what it
# shows and the errors it met, to the server, whose log is read; and whether the tour
# could be run before the Forth was ready, its clock not yet measured. Then it runs the
# first step, a line sent and answered, and says what the console and the pool show,
# and where the focus is once Next has gone through the tour, and what the timeline says
# under the mouse; whether it stays held as the page scrolls and over its card, and goes
# on once the mouse has left the card; whether a drag, the arrow keys once it has the
# focus and a sideways wheel scroll it back, and a click alone does not; whether its
# scale steps by its buttons, the keys and a pinch; and whether each step fits a window
# of 1280 by 680: 823 high for Chrome, of which 143 go to what it draws around the page. Each Chrome has WAIT s to say it: a
# cold one on the CI's runner took more than 19 s (2026-10-25).
#   check_page.sh chrome build-directory [port]
chrome=$1
build=$2
port=${3:-8765}
SETTLE=3
WAIT=60
work=$(mktemp -d)
trap 'kill $browser $server 2>/dev/null; wait 2>/dev/null; rm -rf "$work"' EXIT
mkdir "$work/site"
cp -R "$build"/. "$work/site/"
perl -0pi -e 's{<head>}{<head>
<script>
  window.errors = [];
  addEventListener("error", (e) => errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => errors.push(String(e.reason)));
  console.error = ((said) => (...a) => { errors.push(a.join(" ")); said(...a); })(console.error);
</script>}; s{</body>}{<script>
  const early = document.getElementById("step-run").disabled;
  setTimeout(() => {
    const shown = { early, run: !document.getElementById("step-run").disabled,
                    status: document.getElementById("status").className,
                    lang: document.documentElement.lang,
                    code: document.getElementById("step-code").innerHTML,
                    demo: document.querySelector(".demo a").href };
    document.getElementById("step-run").click();
    const next = document.getElementById("step-next");
    next.focus();
    // In the window of a small laptop, each step: all it speaks of in sight, without a scroll.
    const out = (selector) => {
      const e = document.querySelector(selector);
      return e.offsetParent !== null && e.getBoundingClientRect().bottom > innerHeight + 1;
    };
    const side = document.querySelector(".side");
    const measure = () => ["#terminal", ".board", "#timeline", "#gauge-text", "#pool", "#step-next", "#restart"].filter(out)
      .concat(side.scrollHeight > side.clientHeight + 1 ? ["tour"] : []);
    // With what the step says to watch, written once it has run.
    const unfit = () => (rich(document.getElementById("step-watch"), TOUR[step][lang].watch), measure());
    shown.size = [innerWidth, innerHeight];
    const runAt = () => Math.round(document.getElementById("step-run").getBoundingClientRect().top);
    shown.runAt = [runAt()];
    shown.unfit = [unfit()];
    while (!next.disabled) {
      next.click();
      shown.unfit.push(unfit());
      shown.runAt.push(runAt());
    }
    shown.focus = document.activeElement.id;
    shown.note = document.querySelector("#output .note").lang;
    const pause = document.getElementById("pause"), banner = document.getElementById("frozen");
    shown.banner = [banner.hidden || banner.textContent];
    pause.click();
    shown.banner.push(banner.hidden || banner.textContent);
    pause.click();
    shown.banner.push(banner.hidden || banner.textContent);
    const plot = document.getElementById("timeline"), box = plot.getBoundingClientRect();
    const tip = document.getElementById("tip");
    // The click just emptied the timeline: a run of the 1 ms task under the mouse.
    view.instances.push({ row: 0, start: view.clock - 500000, end: view.clock, over: false, runs: [[view.clock - 500000, view.clock]] });
    plot.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", bubbles: true,
      clientX: box.right - 30, clientY: box.top + (box.height - 18) / 10 }));
    shown.tip = [tip.hidden ? null : tip.textContent, banner.textContent];
    dispatchEvent(new Event("scroll"));
    shown.tip.push(!tip.hidden);
    plot.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    shown.tip.push(tip.hidden);
    // The edge drawn, layout.right, against the one held: the page script shares them.
    const card = plot.closest(".card"), scale = document.getElementById("finer").getBoundingClientRect();
    card.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    const free = layout.right;
    setTimeout(() => {
      shown.moved = layout.right - free;
      document.getElementById("finer").dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse",
        bubbles: true, clientX: scale.left + 5, clientY: scale.top + 5 }));
      const held = view.held;
      setTimeout(() => {
        shown.still = held !== null && view.held === held && layout.right === held;
        card.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
        // A click alone leaves it going; a drag of a few pixels stops it, moved back.
        const press = (type, x) => plot.dispatchEvent(new PointerEvent(type, { pointerType: "mouse", pointerId: 1,
          button: 0, bubbles: true, clientX: x, clientY: box.top + 20 }));
        press("pointerdown", box.right - 100);
        press("pointermove", box.right - 98);
        press("pointerup", box.right - 98);
        shown.dragged = [banner.textContent];
        press("pointerdown", box.right - 100);
        press("pointermove", box.right - 98);
        press("pointermove", box.right - 50);
        press("pointerup", box.right - 50);
        shown.dragged.push(banner.textContent, view.stopped - view.frozen);
        pause.click();
        plot.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        shown.dragged.push(banner.textContent);
        // As wide as on a phone, scrolled back 2 s, a label at each edge: none over another.
        plot.style.width = "294px";
        const context = plot.getContext("2d"), fill = context.fillText, labels = [], column = [];
        context.fillText = function (text, x, y) {
          if (x === 0)
            column.push(y);
          if (this.textAlign === "center")
            labels.push([x - this.measureText(text).width / 2, x + this.measureText(text).width / 2]);
          return fill.apply(this, arguments);
        };
        view.window = 1000000;
        view.scroll(-2000000);
        const names = rowNames;
        rowNames = () => ["a", "b", "c", "d"];
        // The labels of one frame: those drawn after the next one begins.
        requestAnimationFrame(() => { labels.length = column.length = 0; requestAnimationFrame(() => {
        rowNames = names;
        // The names of the rows, each on a line of its own at any height of the timeline.
        shown.names = column.slice().sort((p, q) => p - q).every((y, k, all) => k === 0 || y - all[k - 1] >= 11);
        context.fillText = fill;
        plot.style.width = "";
        const drawn = labels.slice().sort((p, q) => p[0] - q[0]);
        shown.labels = drawn.length > 0 && drawn.every((p, k) => k === 0 || p[0] >= drawn[k - 1][1]) ? true : drawn;
        pause.click();
        plot.focus();
        shown.focus = [shown.focus, document.activeElement === plot];
        plot.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
        shown.scrolled = [banner.textContent];
        shown.back = [view.stopped - view.frozen, view.window];
        pause.click();
        plot.dispatchEvent(new WheelEvent("wheel", { deltaX: -40, bubbles: true, cancelable: true }));
        shown.scrolled.push(banner.textContent);
        pause.click();
        plot.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true, cancelable: true }));
        shown.scrolled.push(banner.textContent);
        // The scale: a step finer or wider by its buttons, the keys and a pinch, within its views.
        const finer = document.getElementById("finer"), wider = document.getElementById("wider");
        const shownSpan = () => document.getElementById("span").textContent;
        view.window = 200000;
        finer.click();
        shown.scale = [shownSpan()];
        for (let k = 0; k < 12; k += 1)
          wider.click();
        shown.scale.push(shownSpan(), wider.getAttribute("aria-disabled"));
        plot.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
        shown.scale.push(shownSpan());
        plot.dispatchEvent(new WheelEvent("wheel", { deltaY: 60, ctrlKey: true, bubbles: true, cancelable: true,
          clientX: box.right - 50, clientY: box.top + 20 }));
        shown.scale.push(shownSpan(), banner.textContent);
        for (let k = 0; k < 12; k += 1)
          plot.dispatchEvent(new KeyboardEvent("keydown", { key: "=", bubbles: true }));
        shown.scale.push(shownSpan(), finer.getAttribute("aria-disabled"));
        plot.dispatchEvent(new KeyboardEvent("keydown", { key: "-", ctrlKey: true, bubbles: true, cancelable: true }));
        shown.scale.push(shownSpan());
        // Stopped, a pinch keeps the time under the pointer where it is drawn; over the
        // column of the rows, that of the left edge.
        view.window = 200000;
        view.pause();
        const under = (x) => view.frozen - view.window + (Math.max(x, box.left + layout.label) - box.left - layout.label) * view.window / (layout.w - layout.label);
        // The pointer where the event has it: its clientX a whole pixel, box.left not
        // at every width of the window.
        const pinch = (x) => new WheelEvent("wheel", { deltaY: -60, ctrlKey: true, bubbles: true,
          cancelable: true, clientX: x, clientY: box.top + 20 });
        const inside = pinch(box.left + 200), aside = pinch(box.left + 10);
        shown.pinched = [under(inside.clientX)];
        plot.dispatchEvent(inside);
        shown.pinched.push(view.window, under(inside.clientX), under(aside.clientX));
        plot.dispatchEvent(aside);
        shown.pinched.push(view.window, under(aside.clientX));
        view.pause();
        for (let k = 0; k < 12; k += 1)
          wider.click();
        // An instance of the console begun before the left edge, a run of it ended there:
        // nothing drawn over the column of the rows.
        view.pause();
        const left = view.frozen - view.window;
        const fake = { row: 5, start: left - 3000, end: null, over: false, runs: [[left - 3000, left - 2000], [left + 1000, null]] };
        view.instances.push(fake);
        const rect = context.fillRect, over = [];
        context.fillRect = function (x, y, w, h) {
          if (Math.min(x, x + w) < layout.label - 0.5)
            over.push([x, w]);
          return rect.apply(this, arguments);
        };
        requestAnimationFrame(() => { over.length = 0; requestAnimationFrame(() => {
        context.fillRect = rect;
        view.instances.splice(view.instances.indexOf(fake), 1);
        view.pause();
        shown.column = over;
        shown.summed = summary.textContent.split(":")[0];
        view.window = 200000;
        // The flow of a step: what to watch said once its lines are typed, what to watch
        // marked, and the one button then going to the next step.
        const run = document.getElementById("step-run"), watch = document.getElementById("step-watch");
        document.getElementById("step-back").click();
        while (step !== 0)
          document.getElementById("step-back").click();
        const silent = () => watch.textContent === "";
        shown.flow = [silent(), run.textContent];
        run.click();
        // A double click: the lines typed by then, the second must not skip what they show.
        setTimeout(() => run.click(), 100);
        setTimeout(() => {
          shown.flow.push(silent(), run.textContent, document.querySelectorAll(".look").length);
          run.click();
          shown.flow.push(step, silent(), document.querySelectorAll(".look").length);
          shown.first = document.querySelector("#pool").textContent;
          // What is written again only if it changed: a live region reads it out each time.
          const title = document.getElementById("step-title"), said = title.firstChild;
          showStep();
          shown.same = title.firstChild === said;
          // A word gone from the pool: nothing to mark. What to watch not behind an edge.
          shown.absent = lookTarget("=nothing");
          shown.clipped = TOUR.flatMap((s) => s.look).filter((l) => l[0] !== "=" &&
            getComputedStyle(lookTarget(l).parentElement).overflow === "hidden");
          // A step left, the timeline no longer waits to stop for it.
          view.watch(3);
          document.getElementById("step-next").click();
          shown.waits = view.freezeRow;
          // The last step, its button not clicked: its answer there, the word seen to work,
          // and only at the pace asked for.
          const help = document.getElementById("step-help");
          while (!document.getElementById("step-next").disabled)
            document.getElementById("step-next").click();
          shown.help = [help.hidden, silent()];
          send(": quick  1 20 lshift toggle ;");
          send(String.fromCharCode(39) + " quick 100 every");
          send(String.fromCharCode(39) + " quick 1000 every");
          setTimeout(() => {
            shown.help.push(silent());
            // Its lines typed, the button rests; the solution shown, it types that.
            run.click();
            setTimeout(() => {
              shown.gate = [run.disabled];
              help.click();
              shown.gate.push(run.disabled);
              shown.help.push(document.getElementById("step-code").textContent.includes("1 20 lshift"));
              run.click();
              setTimeout(() => {
              shown.gate.push(run.disabled);
              shown.help.push(silent());
              shown.endfit = measure();
              // A step whose line fails: not done, and a full dictionary said once, in words.
              const lines = TOUR[0].lines, typed = full;
              TOUR[0].lines = ["nosuchword"];
              full = () => "dictionary";
              document.getElementById("step-back").click();
              while (step !== 0)
                document.getElementById("step-back").click();
              run.click();
              setTimeout(() => {
                full = typed;
                TOUR[0].lines = lines;
                shown.failed = [ran, silent(), document.getElementById("output").textContent.includes("nosuchword"),
                                document.getElementById("output").textContent.split(T[lang].full).length - 1];
                // A paste of several lines: each sent in turn, a definition across two, and
                // the first that fails stops the rest. One too long sends nothing.
                const paste = (text) => {
                  const data = new DataTransfer();
                  data.setData("text/plain", text);
                  input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
                };
                const output = () => document.getElementById("output").textContent;
                const nl = String.fromCharCode(10);
                paste([": pasted", "  4321 ;", "pasted .", "nosuchpasted", "8765 .", ""].join(nl));
                // The editor: it fits the same window; a file dropped, sent, its failing line
                // marked by its number in the text; the line of the caret alone; a Stop, then
                // the rest of the old run does not end the new one; each example runs whole.
                const editorChecks = async () => {
                  const ended = async () => {
                    const until = performance.now() + 5000;
                    do
                      await new Promise((done) => setTimeout(done, 50));
                    while (sending !== null && performance.now() < until);
                    if (sending !== null)
                      throw new Error("still sending: " + said());
                  };
                  const click = (id) => document.getElementById(id).click();
                  const said = () => document.getElementById("code-said").textContent;
                  document.querySelector("#tour [data-tab=editor]").click();
                  shown.editorFit = measure().concat(["#send-all", "#send-fresh"].filter(out));
                  const data = new DataTransfer();
                  data.items.add(new File([[": two  2 ;", "", "two .", "nosuchedited", "7654 .", ""].join(nl)], "mine.fs"));
                  file.saved = code.value;
                  document.getElementById("code").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
                  await new Promise((done) => setTimeout(done, 200));
                  shown.editor = [document.getElementById("file-name").textContent];
                  click("send-all");
                  await ended();
                  shown.editor.push(bad, said(), !badLine.hidden, output().includes("two . 2  ok"), output().includes("7654"));
                  code.setRangeText("5151", code.value.indexOf("nosuchedited"), code.value.indexOf("nosuchedited") + 12, "end");
                  code.dispatchEvent(new Event("input"));
                  shown.editor.push(bad, document.getElementById("file-name").textContent);
                  code.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
                  await ended();
                  shown.editor.push(output().includes("5151 ok"), output().includes("7654"), JSON.parse(localStorage.getItem("draft")).name);
                  click("send-all");
                  click("send-stop");
                  shown.editor.push(sending, said() === T[lang].stopping);
                  document.getElementById("send-fresh").checked = false;
                  click("send-all");
                  await ended();
                  shown.editor.push(said() === T[lang].allSent(4));
                  document.getElementById("send-fresh").checked = true;
                  shown.examples = [];
                  for (const name of Object.keys(STARTS)) {
                    file.saved = code.value;
                    examples.value = name;
                    examples.dispatchEvent(new Event("change"));
                    click("send-all");
                    await ended();
                    shown.examples.push([name, bad, said() === T[lang].allSent(numbered(code.value, 1, LINE).lines.length)]);
                  }
                  // Sent, a program runs on its tasks: Stop is for them too, a definition left
                  // open or not; it says so once they are free.
                  const stopButton = document.getElementById("send-stop");
                  const bound = () => pool.filter((e) => e.state !== 0).length;
                  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
                  const type = (text) => { setFile("typed.fs", text, null); };
                  type([": led 1 15 lshift toggle ;", String.fromCharCode(39) + " led 100 every", ": more", " 1 drop"].join(nl));
                  click("send-all");
                  await ended();
                  await wait(300);
                  shown.stop = [bound(), stopButton.disabled];
                  stopButton.click();
                  shown.stop.push(said() === T[lang].programStopped(false));
                  await wait(700);
                  shown.stop.push(bound(), stopButton.disabled, leds.some((led) => led && led.classList.contains("on")),
                                  said() === T[lang].programStopped(false));
                  // A paste of the console that fails while lines of the editor wait: these go on.
                  document.getElementById("send-fresh").checked = false;
                  type(["1 .", "2 ."].join(nl));
                  paste(["300 ms", "nosuch", "3 ."].join(nl));
                  click("send-all");
                  await ended();
                  shown.stop.push(said() === T[lang].allSent(2));
                  // Another text by the time a line fails: none of its lines is marked.
                  type(["300 ms", "nosuch"].join(nl));
                  click("send-all");
                  type(["a", "b", "c"].join(nl));
                  await ended();
                  shown.stop.push(bad);
                  document.getElementById("send-fresh").checked = true;
                  // Not UTF-8: refused, the text as it was. CR LF: kept for the save.
                  await readFile(new File([Uint8Array.of(0x5C, 0x20, 0xE9)], "latin.fs"), null);
                  shown.stop.push(code.value === ["a", "b", "c"].join(nl), said() === T[lang].notUtf8);
                  const crlf = "1" + String.fromCharCode(13, 10) + "2";
                  await readFile(new File([crlf], "crlf.fs"), null);
                  shown.stop.push(code.value === "1" + nl + "2", fileText() === crlf);
                  await readFile(new File([String.fromCharCode(0xFEFF) + "1" + nl], "bom.fs"), null);
                  shown.stop.push(code.value === "1" + nl, fileText() === String.fromCharCode(0xFEFF) + "1" + nl);
                  // A word bound once more during the Stop: said, and not waited for.
                  type("400 ms");
                  document.getElementById("send-fresh").checked = false;
                  click("send-all");
                  click("send-stop");
                  send(String.fromCharCode(39) + " led 100 every");
                  await wait(1200);
                  shown.stop.push(said() === T[lang].stoppedBound);
                  document.getElementById("send-fresh").checked = true;
                  // A board: its console (pico/console.c) as a serial port, which echoes, runs a
                  // line at a time, answers in order, and tells of a slot once it is bound.
                  const code1 = String.fromCharCode, wrote = [], ring = [], asks = { drop: 0 };
                  let answers = null, until = 0, now = "", slot = "";
                  const tell = (text) => answers.enqueue(new TextEncoder().encode(text));
                  const port = { open: async () => {}, close: async () => {},
                    readable: new ReadableStream({ start: (c) => { answers = c; } }),
                    writable: new WritableStream({ write: (bytes) => {
                      for (const b of bytes)
                        if (b === 6 && asks.drop > 0)
                          asks.drop -= 1;
                        else if (b !== 14 && b !== 15)
                          ring.push(b);
                    } }) };
                  const endLine = (text) => { until = 0; now = ""; tell(text + nl); };
                  setInterval(() => {
                    if (until > 0 && ring.includes(3))
                      endLine(" ms interrupted");
                    else if (until > 0 && performance.now() >= until)
                      endLine(" ok");
                    while (until === 0 && ring.length > 0) {
                      const b = ring.shift();
                      if (b === 3)
                        now = "";
                      else if (b === 5)
                        tell(code1(30) + "p 0" + code1(31));
                      else if (b === 6)
                        tell(code1(30) + "s 0 700000" + nl + slot + code1(31));
                      else if (b !== 13) {
                        now += code1(b);
                        tell(code1(b));
                      }
                      else {
                        wrote.push(now);
                        tell(" ");
                        if (now.startsWith("bind"))
                          slot = "16 3 0 0 0 0 100 w" + nl;
                        if (now === STOP_EVENTS)
                          slot = "";
                        if (now.endsWith(" ms"))
                          until = performance.now() + Number(now.split(" ").at(-2));
                        else if (now.includes("nosuch"))
                          endLine(" nosuch ?");
                        else
                          endLine(" ok");
                      }
                    }
                  }, 5);
                  await connect(async () => port, boardLink);
                  await wait(300);
                  shown.board = [link !== null];
                  // A line typed just before does not answer for the first of the editor.
                  send("300 ms");
                  type(["9 nosuch", "2 ."].join(nl));
                  click("send-all");
                  await ended();
                  shown.board.push(bad, said() === T[lang].sendFailed(1, "nosuch ?"), wrote.at(-1));
                  // Ctrl-C, a paste of the console and the lines of the editor both waiting.
                  type(["1 .", "2 ."].join(nl));
                  paste(["2000 ms", "3 ."].join(nl));
                  click("send-all");
                  await wait(100);
                  getSelection().removeAllRanges();
                  input.focus();
                  input.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true }));
                  await wait(300);
                  shown.board.push(sending, said() === T[lang].sendStopped, boardLines.busy());
                  // Stop during a line that has bound a word to an event, not told of yet.
                  type("bind 2000 ms");
                  click("send-all");
                  await wait(100);
                  click("send-stop");
                  await wait(1200);
                  shown.board.push(slot, wrote.includes(STOP_ALL), said() === T[lang].programStopped(true));
                  // A line typed that waits is left out by Stop, which its loop would hold.
                  slot = "8 1 0 0 0 0 100 w" + nl;
                  await wait(700);
                  send("2000 ms");
                  send("9000 ms");
                  click("send-stop");
                  await wait(1200);
                  shown.board.push(wrote.includes("9000 ms"), said() === T[lang].programStopped(false));
                  slot = "";
                  // The request after a line lost: the line typed next goes all the same.
                  asks.drop = 1;
                  send("31 .");
                  send("32 .");
                  await wait(6500);
                  shown.board.push(wrote.at(-1));
                };
                setTimeout(() => {
                  shown.paste = [output().includes("4321  ok"), output().includes("nosuchpasted"),
                                 output().includes("8765"), output().includes(T[lang].pasteStopped)];
                  paste("1234 ." + nl + "5".repeat(200));
                  setTimeout(() => {
                    shown.paste.push(output().includes("1234"), output().includes(T[lang].pasteLong.replace("{n}", "2")));
                    const pooled = document.querySelector("#pool").textContent, printed = output();
                    editorChecks().catch((e) => errors.push(String(e))).then(() =>
                      fetch("/probe?" + encodeURIComponent(JSON.stringify(Object.assign(shown, {
                        errors, output: printed, pool: pooled })))));
                  }, 500);
                }, 1500);
              }, 1000);
              }, 3500);
            }, 1000);
          }, 1500);
        }, 1000);
        }); });
        }); });
      }, 1000);
    }, 1000);
  }, '$SETTLE'000);
</script>
</body>}' "$work/site/index.html"

# The server ours, serving the page: on a port taken, Chrome would load another's.
if curl -s "http://localhost:$port/" >/dev/null; then
  echo "FAILED  port $port taken"
  exit 1
fi
python3 -m http.server "$port" --directory "$work/site" 2>"$work/server.log" >/dev/null &
server=$!
tries=0
until curl -sf "http://localhost:$port/view.js" >/dev/null; do
  tries=$((tries + 1))
  if ! kill -0 $server 2>/dev/null || [ $tries -gt 50 ]; then
    echo "FAILED  no server of the page on port $port"
    exit 1
  fi
  sleep 0.1
done

failed=0
for lang in en fr; do
  : >"$work/server.log"
  "$chrome" --headless --no-sandbox --user-data-dir="$work/$lang" --enable-logging=stderr --v=0 \
    --remote-debugging-port=0 --window-size=1280,823 --accept-lang=$lang --lang=$lang "http://localhost:$port/" \
    >/dev/null 2>"$work/$lang.log" &
  browser=$!
  deadline=$(($(date +%s) + WAIT))
  until grep -q "GET /probe" "$work/server.log" || [ "$(date +%s)" -ge $deadline ]; do
    sleep 0.1
  done
  kill $browser 2>/dev/null
  wait $browser 2>/dev/null
  shown=$(python3 -c '
import re, sys, urllib.parse
m = re.search(r"GET /probe\?(\S+)", open(sys.argv[1]).read())
print(urllib.parse.unquote(m.group(1)) if m else "{}")' "$work/server.log")
  errors=$(grep -i "uncaught" "$work/$lang.log")
  check() { python3 -c "import json, re, sys; s = json.loads(sys.argv[1]); sys.exit(0 if ($1) else 1)" "$shown"; }
  if [ -n "$errors" ]; then
    echo "FAILED  $lang: $errors"
    failed=1
  elif [ "$shown" = "{}" ]; then
    echo "FAILED  $lang: the page said nothing in $WAIT s; Chrome's log ends:"
    tail -n 20 "$work/$lang.log"
    failed=1
  elif ! check 's["errors"] == []'; then
    echo "FAILED  $lang: errors: $shown"
    failed=1
  elif ! check 's["status"] == "status ready"'; then
    echo "FAILED  $lang: the Forth not ready: $shown"
    failed=1
  elif ! check 's["lang"] == "'$lang'"'; then
    echo "FAILED  $lang: the page not in $lang: $shown"
    failed=1
  elif ! check 're.match(r"<span lang=\"'$lang'\">[^<]+</span>\n: blink ", s["code"])'; then
    echo "FAILED  $lang: the tour's first step not written: $shown"
    failed=1
  elif ! check 's["demo"] == {"en": "https://youtu.be/3fMFzSJFBvo", "fr": "https://youtu.be/f03H2mjgLlU"}["'$lang'"]'; then
    echo "FAILED  $lang: the demo not linked in the language of the web page: $shown"
    failed=1
  elif ! check 's["early"] and s["run"]'; then
    echo "FAILED  $lang: the tour could be run before the Forth was ready, or not after: $shown"
    failed=1
  elif ! check 's["focus"][0] == "step-back" and s["note"] == "'$lang'"'; then
    echo "FAILED  $lang: the focus lost at the tour's end, or the page's notes not in $lang: $shown"
    failed=1
  elif ! check 's["paste"] == [True, True, False, True, False, True]'; then
    echo "FAILED  $lang: a paste of several lines: $shown"
    failed=1
  elif ! check 's["editorFit"] == []'; then
    echo "FAILED  $lang: the editor needs a scroll: $shown"
    failed=1
  elif ! check 's["editor"][:2] == ["mine.fs", 4] and "nosuchedited" in s["editor"][2] and s["editor"][3:] == [True, True, False, 0, "mine.fs •", True, False, "mine.fs", None, True, True]'; then
    echo "FAILED  $lang: the editor: a file sent, its line that fails, a line alone, a Stop: $shown"
    failed=1
  elif ! check 'len(s["examples"]) == 4 and all(e[1:] == [0, True] for e in s["examples"])'; then
    echo "FAILED  $lang: an example of the editor's menu stopped: $shown"
    failed=1
  elif ! check 's["stop"] == [1, False, False, 0, True, False, True, True, 0, True, True, True, True, True, True, True]'; then
    echo "FAILED  $lang: the editor's Stop, a program running: $shown"
    failed=1
  elif ! check 's["board"] == [True, 1, True, "9 nosuch", None, True, False, "", True, True, False, True, "32 ."]'; then
    echo "FAILED  $lang: the editor and the console on a board: $shown"
    failed=1
  elif ! check 's["banner"][0] == "" and s["banner"][1] not in ("", True) and s["banner"][2] == ""'; then
    echo "FAILED  $lang: the timeline stopped without saying so: $shown"
    failed=1
  elif ! check 's["tip"][0] is not None and s["tip"][0].startswith({"en": "Task 1 ms", "fr": "Tâche 1 ms"}["'$lang'"]) and s["tip"][1] == "" and s["tip"][3]'; then
    echo "FAILED  $lang: the timeline said nothing under the mouse, or kept it: $shown"
    failed=1
  elif ! check 's["tip"][2]'; then
    echo "FAILED  $lang: the timeline let go as the page scrolled, the mouse still over it: $shown"
    failed=1
  elif ! check 's["moved"] > 500000'; then
    echo "FAILED  $lang: the timeline held, the mouse gone from its card: $shown"
    failed=1
  elif ! check 's["still"]'; then
    echo "FAILED  $lang: the timeline let go, the mouse still over its card: $shown"
    failed=1
  elif ! check 's["scrolled"][0] == s["banner"][1] and s["scrolled"][1] == s["banner"][1] and s["scrolled"][2] == "" and s["back"][0] == s["back"][1] / 10'; then
    echo "FAILED  $lang: the timeline not scrolled back by the arrow keys or a sideways wheel, or by a wheel up: $shown"
    failed=1
  elif ! check 's["names"]'; then
    echo "FAILED  $lang: the names of the rows over one another: $shown"
    failed=1
  elif ! check 's["labels"] is True'; then
    echo "FAILED  $lang: labels of the axis over one another: $shown"
    failed=1
  elif ! check 's["scale"][:6] == ["100 ms", "10 s", "true", "5 s", "10 s", ""] and s["scale"][6:] == ["20 ms", "true", "20 ms"] and s["summed"].strip() in ("In the last 10 s", "Sur les 10 dernières secondes")'; then
    echo "FAILED  $lang: the scale not stepped by its buttons, the keys or a pinch: $shown"
    failed=1
  elif ! check 'abs(s["pinched"][2] - s["pinched"][0]) < 1 and s["pinched"][1] == 100000 and abs(s["pinched"][5] - s["pinched"][3]) < 1 and s["pinched"][4] == 50000'; then
    echo "FAILED  $lang: a pinch, stopped, moved the time under the pointer: $shown"
    failed=1
  elif ! check 's["column"] == []'; then
    echo "FAILED  $lang: a run before the left edge drawn over the column of the rows: $shown"
    failed=1
  elif ! check 's["focus"][1]'; then
    echo "FAILED  $lang: the timeline cannot have the focus: $shown"
    failed=1
  elif ! check 's["dragged"][0] == "" and s["dragged"][1] == s["banner"][1] and s["dragged"][2] > 0 and s["dragged"][3] == ""'; then
    echo "FAILED  $lang: the timeline stopped by a click or a later arrow, or not by a drag: $shown"
    failed=1
  elif ! check 's["flow"][0] and not s["flow"][2] and s["flow"][1] != s["flow"][3] and s["flow"][4] >= 2 and s["flow"][5:] == [1, True, 0]'; then
    echo "FAILED  $lang: the steps of the tour do not flow: $shown"
    failed=1
  elif ! check 's["help"] == [False, True, True, True, False]'; then
    echo "FAILED  $lang: the last step gives no answer, does not see the word work, or takes another pace: $shown"
    failed=1
  elif ! check 's["gate"] == [True, False, False]'; then
    echo "FAILED  $lang: the button at the last step not free to type the solution: $shown"
    failed=1
  elif ! check 's["endfit"] == []'; then
    echo "FAILED  $lang: the last step, done, needs a scroll: $shown"
    failed=1
  elif ! check 's["failed"] == [None, True, False, 1]'; then
    echo "FAILED  $lang: a step whose line failed shown as done, or its error said twice: $shown"
    failed=1
  elif ! check 's["absent"] is None and s["clipped"] == [] and s["waits"] is None and s["same"]'; then
    echo "FAILED  $lang: what to watch missing or clipped, the timeline still waiting, or the title written again: $shown"
    failed=1
  elif ! check 'len(set(s["runAt"])) == 1'; then
    echo "FAILED  $lang: the button that types the lines moves from step to step: $shown"
    failed=1
  elif ! check 's["size"][1] <= 680 and all(u == [] for u in s["unfit"])'; then
    echo "FAILED  $lang: a step needs a scroll: $shown"
    failed=1
  elif ! check 're.search(r"›\n: blink", s["output"])'; then
    echo "FAILED  $lang: the answer of a line that sets a step up shown: $shown"
    failed=1
  elif ! check '"slot 8  ok" in s["output"] and "blink" in s["first"]'; then
    echo "FAILED  $lang: the tour's first step not run: $shown"
    failed=1
  else
    echo "ok      the page in $lang"
  fi
done
exit $failed
