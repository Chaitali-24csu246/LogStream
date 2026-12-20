# LogStream 50K · Task 04

A browser terminal built with HTML, CSS and vanilla JavaScript. Open index.html in a modern browser. No dependencies or build step. Click a row to inspect or copy its full text, including fields hidden on small screens.

**Source note.** The [challenge brief](https://geekhaven-scriptwars-2026.vercel.app/tasks/logstream-50k) mentions an organiser-supplied generator.js. No starter download was linked in the brief I could access. This package includes an independently written generator.js. Its createStream() provides initial(), start(callback) and stop(). It seeds 50,000 records and targets one every 40 ms. If a separate official generator is distributed, adapt these three calls and normalize() to its actual interface.

![Live dashboard](desktop.png)

## Quick judging walkthrough

1. Watch the totals increase and compare the DOM counter with `document.querySelectorAll('.log-row').length` in DevTools. Zoom out, drag the scrollbar and try each level.
2. Scroll up. The view holds position as the unread count increases. Press G to resume following. Space pauses actual ingestion.
3. Press 3, then / and type **timeout**. The first result is selected. Enter and Shift+Enter move between results. The filtered count refers to severity. The smaller number beside the search field counts matching lines.
4. Enable .* and try `timeout|refused`. Try `[` for an invalid expression. Escape clears the query. Search covers all fields, including the hidden service and line number on mobile. Tap a row for full details.
5. The Canvas plot displays error percentages across the most recent 1,500 records in 60 buckets of 25. This represents about 60 seconds of active streaming. Pausing freezes the sample. Filtering does not change the overall error rate.

![Regex matches for filtered errors](matches.png)

<img src="mobile.png" width="245" alt="Portrait search"> <img src="landscape.png" width="505" alt="Landscape search">

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| / | Focus and select search |
| Enter / Shift+Enter | Next / previous matching row |
| Space | Pause / resume |
| G | Jump to latest |
| 0 / 1 / 2 / 3 / 4 | All / INFO / WARN / ERROR / DEBUG |
| T | Toggle light and dark |
| ? | Open help |
| Esc | Clear search or close the current dialog |

Single-letter shortcuts are inactive while typing. Use the arrow buttons beside search on touch screens.

## Question 1 — How do rows update and stay below the cap?

In app.js, schedule() coalesces scroll events and incoming records into one requestAnimationFrame callback. render() uses a full-height spacer of visible.length × rowHeight and translates #slice vertically by start × rowHeight. Every line has the same border-box height. Long messages truncate instead of wrapping, so they cannot shift subsequent rows.

getVisibleRange() starts four rows before floor(scrollTop / rowHeight), clamped at zero. Its exclusive end is the minimum of the filtered length, start + 60 and start + ceil(height / rowHeight) + 9. render() uses max(34, ceil(height / 50)) CSS pixels for each row. Even an extremely tall viewport needs at most 50 full row heights plus nine slots. A height change keeps the same fractional row anchor while reading.

resizePool() enforces a second cap of 60. It recycles attached elements by rotating the pool for small movements, detaches excess rows before adding any and caches detached slots for reuse. makeRow() is the only function creating a .log-row. fill() skips unchanged records and builds highlights from text nodes and mark elements. No log or expression is parsed as HTML. The node counter reads the actual number of attached rows.

## Question 2 — How are user scrolling and filtered jumps distinguished?

While pinned, render() advances toward the latest scroll offset. move() stores the expected programmatic position. The scroll handler compares the observed position with expected using a small rounding tolerance. An upward wheel gesture, downward finger drag, upward navigation key or unexpected decreasing scrollTop calls release(). That clears the follow flag immediately. New records still enter the filtered history and increment unseen. Returning to the bottom or pressing G calls latest().

filter() creates visible in chronological order for the chosen severity. append() checks every incoming record against that same level. matches contains positions in visible, never original log IDs. jump() wraps the selected match and centres its filtered position with:

```js
const position = matches[selected];
move(position * rowHeight - Math.floor((view.clientHeight - rowHeight) / 2));
```

For example, filtered index 100, 34 px rows and a 510 px viewport give scrollTop 3,162 px. move() clamps to the available range. Jumping releases follow mode so the next live arrival cannot move the result.

## Performance and limits

Literal search is debounced by 90 ms. Incoming lines are tested incrementally. Regex matching and span detection run in a disposable Web Worker with a 1.8 second timeout per batch. Invalid or excessively slow patterns report an inline error. Stop/start controls manage a single source timer. pagehide stops timers, terminates the worker and cancels the queued frame.

Total counts all emitted records. Filtered and search counts cover retained history. At 150,001 records the oldest 10,000 expire together, keeping array sizes bounded and the spacer manageable at ordinary zoom levels. A suspended browser can throttle timers. The simulator avoids replaying a large backlog on wake.

## Publish

Extract the ZIP into the root of a public repository. Keep index.html, app.js, generator.js and the screenshots together. In Settings → Pages choose Deploy from a branch, main, / (root). Save, open the published link and repeat the walkthrough before submitting.

## Verification

Chromium tests used a MutationObserver to sample the attached row count. The observed peak was 59, including a 3,200 px test window and CSS scale simulations from 0.5 to 2. The spacer height matched the record count times row height. The checks also covered sticky scrolling, keyboard navigation, filtered search, regex syntax and timeout, HTML-like text, phone layouts and a synthetic burst of 102,000 additional records. No console errors were observed in that run. These tests do not certify frame rates on every device or physical browser zoom setting.

## Challenge checklist

- [x] Load 50,000 initial records and target 25 incoming records per second using the local simulator.
- [x] Cap attached .log-row elements at 60.
- [x] Virtualize scrolling with a full-height spacer and fixed-height rows.
- [x] Release follow mode on upward scrolling and show Jump to Latest.
- [x] Filter historical and incoming records by severity.
- [x] Highlight live keyword matches and count matching lines.
- [x] Navigate directly to previous and next matches.
- [x] Show total, filtered and DOM counts with Pause / Resume.
- [x] Include both optional features, regex with errors and a Canvas error chart.
- [x] Check console output and bound retained history.
- [ ] Complete publishing. Documentation and screenshots are included. Verify the live URL after deployment and confirm starter compatibility with the organisers.
