// Local replacement source. The challenge page does not link its starter file.
function createStream() {
  const services = [
    "gateway",
    "payments",
    "worker",
    "identity",
    "catalog",
    "cache",
    "orders",
    "metrics",
  ];
  const messages = {
    INFO: [
      "Request completed · 200 OK",
      "Health check passed",
      "Session refreshed",
      "Batch committed",
      "Connection established",
      "GET /api/v1/items · 200 OK",
    ],
    WARN: [
      "Retry scheduled after timeout",
      "Cache miss · fallback enabled",
      "Slow database query",
      "Rate limit approaching",
    ],
    ERROR: [
      "Upstream timeout · 504",
      "Database connection refused",
      "Failed to publish event",
      "Token expired · 401",
    ],
    DEBUG: [
      "Inspecting request headers",
      "Cache lookup complete",
      "Trace sampled",
      "Worker queue drained",
    ],
  };
  let serial = 0,
    seed = 901,
    timer;
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pick = (a) => a[Math.floor(random() * a.length)];
  function make(stamp) {
    const p = random(),
      level =
        p < 0.54 ? "INFO" : p < 0.72 ? "DEBUG" : p < 0.92 ? "WARN" : "ERROR";
    return {
      id: ++serial,
      stamp,
      level,
      service: pick(services),
      message:
        pick(messages[level]) +
        "  ·  " +
        Math.ceil(random() * 460) +
        " ms  ·  req_" +
        serial.toString(36).padStart(5, "0"),
    };
  }
  function stop() {
    clearInterval(timer);
    timer = null;
  }
  function start(push) {
    stop();
    let due = performance.now() + 40;
    timer = setInterval(() => {
      const t = performance.now();
      if (t - due > 2000) due = t;
      while (due <= t) {
        push(make(Date.now() - Math.round(t - due)));
        due += 40;
      }
    }, 16);
  }
  return {
    initial() {
      const end = Date.now();
      return Array.from({ length: 50000 }, (_, i) =>
        make(end - (50000 - i) * 40),
      );
    },
    start,
    stop,
  };
}
