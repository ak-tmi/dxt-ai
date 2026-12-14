// Work through a list a few items at a time. Each worker takes the next item as soon as it is free, so one slow
// item does not hold the others up. `stopped()` is asked before every take; items already started still finish.
// The job handles its own errors: a job that throws ends the whole run with that error.
export async function runPool(items, width, job, stopped = () => false) {
  const queue = items.slice();
  const worker = async () => { while (queue.length && !stopped()) await job(queue.shift()); };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(width, queue.length)) }, worker));
}
