"use strict";
const $ = (id) => document.getElementById(id),
  view = $("viewport"),
  slice = $("slice"),
  query = $("query"),
  source = createStream();
const levels = ["All", "INFO", "WARN", "ERROR", "DEBUG"],
  CAP = 60,
  format = new Intl.NumberFormat("en-US"),
  fmt = (v) => format.format(v);
let historyRows = [],
  visible = [],
  matches = [],
  ranges = new Map(),
  level = "All",
  text = "",
  regex = false,
  selected = -1,
  paused = false,
  pinned = true,
  unseen = 0;
let rowHeight = 34,
  frame = 0,
  expected = null,
  lastTop = 0,
  lastTime = 0,
  paintVersion = 0,
  forceBottom = true,
  worker = null,
  watchdog,
  busy = false,
  sent = 0,
  searchTimer,
  firstMatch = false;
const cache = [],
  reduce = matchMedia("(prefers-reduced-motion:reduce)");
function put(el, value) {
  if (el.textContent !== String(value)) el.textContent = value;
}
function normalize(log) {
  const fields = [
    String(log.id),
    new Date(log.stamp).toISOString().slice(11, 23),
    log.level,
    log.service,
    log.message,
  ];
  return { id: log.id, level: log.level, fields, plain: fields.join(" ") };
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(render);
}
function makeRow() {
  const el = document.createElement("div");
  el.className = "log-row";
  for (const tag of ["span", "time", "span", "span", "span"])
    el.append(document.createElement(tag));
  el.children[0].className = "line";
  el.children[3].className = "service";
  return el;
}
let previousStart = 0;
function resizePool(count, start) {
  // Rotate attached slots for small scrolls. Only newly exposed lines need new text.
  const size = slice.childElementCount,
    delta = start - previousStart;
  if (Math.abs(delta) < size) {
    for (let i = 0; i < Math.abs(delta); i++) {
      if (delta > 0) {
        const first = cache.shift();
        cache.splice(size - 1, 0, first);
        slice.append(first);
      } else {
        const last = cache.splice(size - 1, 1)[0];
        cache.unshift(last);
        slice.prepend(last);
      }
    }
  }
  previousStart = start;
  const needed = Math.min(CAP, count);
  while (slice.childElementCount > needed) slice.lastElementChild.remove();
  while (slice.childElementCount < needed) {
    const slot = slice.childElementCount;
    if (!cache[slot]) cache.push(makeRow());
    slice.append(cache[slot]);
  }
}
function fill(el, row, index) {
  el.classList.toggle("current", matches[selected] === index);
  if (
    el.entry === row &&
    el.version === paintVersion &&
    el.ranges === ranges.get(index)
  )
    return;
  el.ranges = ranges.get(index);
  el.entry = row;
  el.version = paintVersion;
  el.children[2].className = "badge " + row.level;
  const spans = ranges.get(index) || [];
  let start = 0;
  row.fields.forEach((field, i) => {
    const cell = el.children[i],
      end = start + field.length;
    let at = start;
    cell.replaceChildren();
    for (let j = 0; j < spans.length; j += 2) {
      const a = Math.max(start, spans[j]),
        b = Math.min(end, spans[j + 1]);
      if (a >= b) continue;
      const mark = document.createElement("mark");
      mark.textContent = field.slice(a - start, b - start);
      cell.append(field.slice(at - start, a - start), mark);
      at = b;
    }
    cell.append(field.slice(at - start));
    start = end + 1;
  });
}
function getVisibleRange(top, height) {
  const start = Math.max(0, Math.floor(top / rowHeight) - 4);
  return {
    start,
    end: Math.min(
      visible.length,
      start + CAP,
      start + Math.ceil(height / rowHeight) + 9,
    ),
  };
}
function move(top) {
  expected = Math.max(
    0,
    Math.min(top, Math.max(0, visible.length * rowHeight - view.clientHeight)),
  );
  view.scrollTop = expected;
  lastTop = expected;
}
function render(time) {
  frame = 0;
  const height = view.clientHeight,
    old = rowHeight,
    anchor = view.scrollTop / old;
  rowHeight = Math.max(34, Math.ceil(height / 50));
  if (old !== rowHeight) slice.style.setProperty("--rh", rowHeight + "px");
  const whole = visible.length * rowHeight,
    max = Math.max(0, whole - height);
  if ($("spacer").style.height !== whole + "px")
    $("spacer").style.height = whole + "px";
  if (old !== rowHeight && !pinned) move(anchor * rowHeight);
  if (pinned) {
    const gap = max - view.scrollTop;
    const dt = Math.min(50, time - lastTime);
    if (forceBottom || reduce.matches || gap < 2 || gap > height) move(max);
    else {
      move(view.scrollTop + Math.max(1, gap * (1 - Math.exp(-dt / 18))));
      schedule();
    }
  }
  forceBottom = false;
  lastTime = time;
  const { start, end } = getVisibleRange(view.scrollTop, height);
  resizePool(end - start, start);
  slice.style.transform = "translateY(" + start * rowHeight + "px)";
  for (let i = start; i < end; i++) fill(cache[i - start], visible[i], i);
  put($("total"), fmt(historyRows.at(-1)?.id || 0));
  put($("filtered"), fmt(visible.length));
  put($("nodes"), slice.childElementCount);
  put(
    $("hits"),
    busy
      ? "…"
      : !text
        ? ""
        : (selected < 0 ? "" : fmt(selected + 1) + "/") + fmt(matches.length),
  );
  $("slash").hidden = !!text;
  $("prev").disabled = $("next").disabled = busy || !matches.length;
  $("latest").hidden = pinned;
  put($("latest"), "↓ Jump to Latest" + (unseen ? " · " + fmt(unseen) : ""));
  put(
    $("pin"),
    (pinned ? "↓ Following" : "◇ Reading") +
      " · " +
      level +
      (historyRows[0]?.id > 1 ? " · rolling history" : ""),
  );
}
function release() {
  if (pinned) {
    pinned = false;
    expected = null;
    $("latest").hidden = false;
    schedule();
  }
}
function latest() {
  firstMatch = false;
  pinned = true;
  forceBottom = true;
  unseen = 0;
  selected = -1;
  schedule();
}
view.addEventListener(
  "wheel",
  (e) => {
    if (e.deltaY < 0 && !e.ctrlKey) release();
  },
  { passive: true },
);
let finger;
view.addEventListener("touchstart", (e) => (finger = e.touches[0].clientY), {
  passive: true,
});
view.addEventListener(
  "touchmove",
  (e) => {
    let y = e.touches[0].clientY;
    if (y > finger) release();
    finger = y;
  },
  { passive: true },
);
view.onscroll = () => {
  const top = view.scrollTop,
    own = expected !== null && Math.abs(top - expected) < 1.1;
  if (!own) {
    if (top < lastTop) release();
    else if (top > lastTop && view.scrollHeight - view.clientHeight - top < 2)
      latest();
  }
  expected = null;
  lastTop = top;
  schedule();
};
$("latest").onclick = latest;
function jump(direction) {
  if (busy || !matches.length) return;
  selected =
    selected < 0
      ? direction > 0
        ? 0
        : matches.length - 1
      : (selected + direction + matches.length) % matches.length;
  release();
  const position = matches[selected];
  $("spacer").style.height = visible.length * rowHeight + "px";
  move(position * rowHeight - Math.floor((view.clientHeight - rowHeight) / 2));
  schedule();
}
$("next").onclick = () => jump(1);
$("prev").onclick = () => jump(-1);
function literal(i) {
  const s = visible[i].plain.toLowerCase(),
    spans = [];
  let pos = 0;
  while ((pos = s.indexOf(text, pos)) >= 0) {
    spans.push(pos, pos + text.length);
    pos += text.length;
  }
  if (spans.length) {
    matches.push(i);
    ranges.set(i, spans);
  }
}
// Patterns run only in this disposable worker, including highlighting offsets.
function regexJob() {
  let re;
  self.onmessage = ({ data: { pattern, lines, base } }) => {
    try {
      if (pattern !== undefined) re = new RegExp(pattern, "gi");
      const result = [];
      lines.forEach((line, i) => {
        const spans = [];
        re.lastIndex = 0;
        let hit,
          found = false;
        while ((hit = re.exec(line))) {
          found = true;
          if (hit[0].length) spans.push(hit.index, re.lastIndex);
          else re.lastIndex++;
        }
        if (found) result.push([base + i, spans]);
      });
      self.postMessage({ result });
    } catch {
      self.postMessage({ error: "Invalid regex. Check brackets and escapes." });
    }
  };
}
let pending = false;
function stopRegex() {
  clearTimeout(watchdog);
  worker?.terminate();
  worker = null;
  pending = false;
  busy = false;
}
function fail(message) {
  stopRegex();
  put($("issue"), message);
  schedule();
}
function dispatch() {
  if (!worker || pending || sent >= visible.length) return;
  pending = true;
  const base = sent;
  sent = visible.length;
  worker.postMessage({
    pattern: base === 0 ? text : undefined,
    lines: visible.slice(base).map((r) => r.plain),
    base,
  });
  watchdog = setTimeout(
    () => fail("Regex took too long. Try a narrower pattern."),
    1800,
  );
}
function found() {
  if (firstMatch && matches.length) {
    firstMatch = false;
    jump(1);
  }
  schedule();
}
function startRegex() {
  const url = URL.createObjectURL(
    new Blob(["(" + regexJob.toString() + ")()"], { type: "text/javascript" }),
  );
  const current = (worker = new Worker(url));
  URL.revokeObjectURL(url);
  sent = 0;
  busy = true;
  current.onmessage = ({ data }) => {
    if (worker !== current) return;
    clearTimeout(watchdog);
    pending = false;
    busy = false;
    if (data.error) return fail(data.error);
    for (const [i, spans] of data.result) {
      matches.push(i);
      ranges.set(i, spans);
    }

    found();
    dispatch();
  };
  current.onerror = (e) => {
    e.preventDefault();
    if (current === worker)
      fail("Search worker unavailable. Use literal search.");
  };
  dispatch();
}
function search(autoJump = true) {
  clearTimeout(searchTimer);
  stopRegex();
  put($("issue"), "");
  selected = -1;
  matches = [];
  ranges.clear();
  paintVersion++;
  text = regex ? query.value : query.value.toLowerCase();
  firstMatch = !!text && autoJump;
  if (text) {
    if (regex) startRegex();
    else for (let i = 0; i < visible.length; i++) literal(i);
  }
  found();
}
query.oninput = () => {
  busy = true;
  schedule();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(search, 90);
};
$("regex").onclick = () => {
  regex = !regex;
  $("regex").setAttribute("aria-pressed", regex);
  search();
  query.focus();
};
function filter(l) {
  level = l;
  visible = historyRows.filter((r) => l === "All" || r.level === l);
  levels.forEach((x, i) =>
    $("levels").children[i].setAttribute("aria-pressed", x === level),
  );
  latest();
  search();
}
levels.forEach((l, i) => {
  const el = document.createElement("button");
  el.className = l;
  el.textContent = l;
  el.title = l + " (" + i + ")";
  el.onclick = () => filter(l);
  $("levels").append(el);
});
function append(raw) {
  const row = normalize(raw);
  historyRows.push(row);
  if (level === "All" || row.level === level) {
    visible.push(row);
    if (!pinned) unseen++;
    if (text) {
      if (regex) dispatch();
      else {
        literal(visible.length - 1);
        found();
      }
    }
  }
  if (historyRows.length > 150000) {
    const removed = historyRows.splice(0, 10000),
      count = removed.filter(
        (r) => level === "All" || r.level === level,
      ).length;
    visible.splice(0, count);
    const oldTop = view.scrollTop;
    if (!pinned) move(Math.max(0, oldTop - count * rowHeight));
    search(false);
  }
  schedule();
}
function chart() {
  const el = $("chart"),
    ctx = el.getContext("2d"),
    dpr = Math.min(2, devicePixelRatio);
  el.width = Math.round(el.clientWidth * dpr);
  el.height = Math.round(el.clientHeight * dpr);
  const w = el.width,
    h = el.height,
    points = [];
  let errors = 0;
  for (let i = historyRows.length - 1500; i < historyRows.length; i += 25) {
    let n = 0;
    for (let j = 0; j < 25; j++) if (historyRows[i + j]?.level === "ERROR") n++;
    points.push(n);
    errors += n;
  }
  put($("rate"), (errors / 15).toFixed(1) + "%");
  ctx.beginPath();
  points.forEach((v, i) =>
    ctx.lineTo((i * w) / 59, h - 2 - (v * (h - 5)) / Math.max(8, ...points)),
  );
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue(
    "--pink",
  );
  ctx.lineWidth = 1.5 * dpr;
  ctx.stroke();
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.fillStyle = "#ed42621e";
  ctx.fill();
}
function toggle() {
  paused = !paused;
  if (paused) source.stop();
  else source.start(append);
  put($("pause"), paused ? "▷ Resume" : "Ⅱ Pause");
  put($("live"), paused ? "● PAUSED" : "● LIVE");
  $("live").classList.toggle("off", paused);
  put($("speed"), paused ? "Paused" : "25 logs/s");
}
$("pause").onclick = toggle;
$("theme").onclick = () => {
  document.documentElement.classList.toggle("dark");
  chart();
};
slice.onclick = (e) => {
  const row = e.target.closest(".log-row")?.entry;
  if (!row) return;
  put($("which"), "Line " + fmt(row.id));
  put($("full"), row.plain);
  put($("copy"), "Copy line");
  $("detail").showModal();
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("full").textContent);
    put($("copy"), "Copied ✓");
  } catch {
    put($("copy"), "Select the text above to copy");
  }
};
$("help").onclick = () => $("guide").showModal();
for (const [key, label] of [
  ["/", "Find logs"],
  ["Enter / Shift+Enter", "Next / previous"],
  ["Space", "Pause / resume"],
  ["0–4", "All, Info, Warn, Error, Debug"],
  ["G", "Jump to latest"],
  ["T", "Light / dark theme"],
  ["Esc", "Clear search or close"],
  ["?", "Keyboard help"],
]) {
  const line = document.createElement("div"),
    kbd = document.createElement("kbd");
  line.className = "keys";
  kbd.textContent = key;
  line.append(label, kbd);
  $("keys").append(line);
}
document.onkeydown = (e) => {
  if (
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    document.querySelector("dialog[open]") ||
    e.isComposing
  )
    return;
  const k = e.key.toLowerCase();
  if (k === "escape") {
    query.value = "";
    search();
    query.blur();
    return;
  }
  if (k === "enter" && (e.target === query || e.target.tagName !== "BUTTON")) {
    e.preventDefault();
    jump(e.shiftKey ? -1 : 1);
    return;
  }
  if (e.target === query) return;
  if (k === "arrowup" || k === "pageup" || k === "home") {
    release();
    view.focus();
    return;
  }
  if (k === "/") {
    query.focus();
    query.select();
  } else if (k === " ") {
    if (!e.repeat) toggle();
  } else if (k === "g") latest();
  else if (k === "t") $("theme").click();
  else if (k === "?") $("help").click();
  else if (/^[0-4]$/.test(k)) filter(levels[+k]);
  else return;
  e.preventDefault();
};
let plotTimer;
function start() {
  if (!paused) source.start(append);
  clearInterval(plotTimer);
  plotTimer = setInterval(chart, 1000);
}
historyRows = source.initial().map(normalize);
filter("All");
chart();
start();
new ResizeObserver(() => {
  schedule();
  chart();
}).observe(view);
addEventListener("pagehide", () => {
  source.stop();
  clearInterval(plotTimer);
  stopRegex();
  clearTimeout(searchTimer);
  cancelAnimationFrame(frame);
  frame = 0;
});
addEventListener("pageshow", (e) => {
  if (e.persisted) {
    search();
    start();
  }
});
