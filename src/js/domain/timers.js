/** Rules of countdown timers and the stopwatch. */
export const MAX_TIMERS = 8;

export const isTimerMinutes = (minutes) => minutes >= 1 && minutes <= 180;
export const startedRun = (minutes, now) => ({ end: now + minutes * 60000, total: minutes * 60000 });
export const isLiveRun = (run, now) => !!run && run.end > now && run.total > 0;
/** The first colour no timer uses yet; when all are taken they repeat. */
export const nextTimerColor = (timers, palette) => {
  const used = new Set(timers.map((t) => t.color));
  return palette.find((c) => !used.has(c)) || palette[timers.length % palette.length];
};
export const stopwatchElapsedMs = (stopwatch, now) => stopwatch.elapsedMs + (stopwatch.startedAt ? Math.max(0, now - stopwatch.startedAt) : 0);
export const isStopwatchUsed = (stopwatch) => !!(stopwatch.startedAt || stopwatch.elapsedMs);
