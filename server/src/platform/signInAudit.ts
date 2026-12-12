// A process-local aggregate only. No account, submitted input, network address
// or request metadata ever enters this counter or the persistent admin log.
const UTC_DAY_MS = 86_400_000;
const minuteOf = (time: number) => Math.floor(time / 60_000) * 60_000;

function emptyCounts() {
  const empty = () => ({ count: 0, lastMinute: null as number | null });
  return {
    unknown: empty(), invalid: empty(), suspended: empty(), limited: empty(),
    ownerViews: empty(), deniedViews: empty(),
  };
}

export function createSignInAudit() {
  let counts = emptyCounts();
  let day: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function expire() {
    counts = emptyCounts();
    day = undefined;
    timer = undefined;
  }

  function record(reason: keyof typeof counts) {
    const now = Date.now();
    const currentDay = Math.floor(now / UTC_DAY_MS);
    // Also enforce the boundary synchronously if the server slept or the
    // event loop has not yet processed the expiry timer.
    if (currentDay !== day) {
      clearTimeout(timer);
      counts = emptyCounts();
      day = currentDay;
      timer = setTimeout(expire, (currentDay + 1) * UTC_DAY_MS - now);
      timer.unref();
    }
    const entry = counts[reason];
    entry.count += 1;
    entry.lastMinute = minuteOf(now);
  }

  return {
    rejected: (reason: "unknown" | "invalid" | "suspended" | "limited") => record(reason),
    denied: () => record("deniedViews"),
    review() {
      record("ownerViews");
      return { asOf: counts.ownerViews.lastMinute, counts };
    },
  };
}
