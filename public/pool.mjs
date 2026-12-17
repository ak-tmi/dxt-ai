// Work through a list a few items at a time. Each worker takes the next item as soon as it is free, so one slow
// item does not hold the others up. `stopped()` is asked before every take; items already started still finish.
// The job handles its own errors: a job that throws ends the whole run with that error.
// A shared limit on how often background work may start: at most `perMinute` starts in any minute, and none
// while paused. wait() is the time until the next start is allowed: 0 now, Infinity when stopped for good.
export function createThrottle({ perMinute, now = () => Date.now() }) {
  const times = []; let stopUntil = 0;
  return {
    wait() {
      const t = now();
      while (times.length && t - times[0] >= 60_000) times.shift();
      if (t < stopUntil) return stopUntil - t;
      return times.length < perMinute ? 0 : 60_000 - (t - times[0]);
    },
    take() { times.push(now()); },
    pause(ms) { stopUntil = ms === Infinity ? Infinity : now() + ms; },
  };
}

// Background work under a throttle: up to `width` jobs at a time, only while visible(). When the throttle has no
// room it looks again when there is some; wake() looks again at once (the page was shown again). A job that
// resolves to 'retry' goes back to the front of the queue, once. Nothing runs until wake() is first called.
export function runThrottled(items, { width, throttle, job, visible = () => true, later = (fn, ms) => setTimeout(fn, ms), cancel = clearTimeout }) {
  const queue = items.slice(), retried = new Set();
  let live = true, running = 0, timer = null;
  const pump = () => {
    if (timer !== null) { cancel(timer); timer = null; }
    if (!live) return;
    while (running < width && queue.length && visible() && throttle.wait() === 0) {
      const item = queue.shift();
      throttle.take(); running++;
      Promise.resolve().then(() => job(item)).then((r) => { if (r === 'retry' && !retried.has(item)) { retried.add(item); queue.unshift(item); } }, () => {})
        .then(() => { running--; pump(); });
    }
    const w = throttle.wait();
    if (queue.length && visible() && w > 0 && w !== Infinity) timer = later(pump, w);
  };
  return { wake: pump, stop() { live = false; if (timer !== null) { cancel(timer); timer = null; } }, left: () => queue.length };
}

export async function runPool(items, width, job, stopped = () => false) {
  const queue = items.slice();
  const worker = async () => { while (queue.length && !stopped()) await job(queue.shift()); };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(width, queue.length)) }, worker));
}
