/*
 * Work the app does when it comes back to the foreground must not repeat on
 * every flicker: a permission dialog, the screen recorder, the camera or a
 * notification shade all send the app to the background and back, sometimes
 * many times a minute. `everyAtMost` runs a task at most once per gap and
 * shares one run between callers that arrive while it is in flight.
 */
export const everyAtMost = <T,>(gapMs: number, task: () => Promise<T>) => {
  let last = 0;
  let running: Promise<T> | null = null;
  const run = (force = false): Promise<T | undefined> => {
    if (running) return running;
    if (!force && Date.now() - last < gapMs) return Promise.resolve(undefined);
    last = Date.now();
    running = task().finally(() => {
      running = null;
    });
    return running;
  };
  return run;
};
