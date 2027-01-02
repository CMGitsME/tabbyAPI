// Pure helpers for the usage-statistics chart: interval generation in
// local time, axis scaling, label thinning and drill-down targets.
// No DOM access here, so the logic can be unit-tested with node.

const DAY_MS = 86400000;
const HOUR_MS = 3600000;

export function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function startOfWeek(d) {
  // Monday-start weeks, matching the server's period_bounds
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return monday;
}

export function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function startOfQuarter(d) {
  return new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1);
}

export function startOfYear(d) {
  return new Date(d.getFullYear(), 0, 1);
}

const STARTERS = {
  // Truncate within the instant's own local hour (minutes/seconds
  // only) instead of rebuilding the wall-clock time: on the fall-back
  // day the two occurrences of the repeated hour share the same
  // wall-clock fields, and a Date constructor resolves the ambiguous
  // time to the first occurrence, which would collapse a drill-down
  // on the second 02:00 back to the first.
  hour: (d) => new Date(d.getTime() - (d.getMinutes() * 60000 + d.getSeconds() * 1000 + d.getMilliseconds())),
  day: startOfDay,
  week: startOfWeek,
  month: startOfMonth,
  quarter: startOfQuarter,
  year: startOfYear,
};

export function nextInterval(start, granularity) {
  const d = new Date(start);
  switch (granularity) {
    // Hours advance by elapsed time, not wall clock: on the fall-back
    // day both occurrences of the repeated hour get their own
    // interval, on the spring-forward day the nonexistent hour is
    // skipped instead of being invented
    case "hour": return new Date(d.getTime() + HOUR_MS);
    case "day": return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    case "week": return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7);
    case "month": return new Date(d.getFullYear(), d.getMonth() + 1, 1);
    case "quarter": return new Date(d.getFullYear(), d.getMonth() + 3, 1);
    case "year": return new Date(d.getFullYear() + 1, 0, 1);
    default: throw new Error(`unknown granularity ${granularity}`);
  }
}

// All intervals of `granularity` covering [startEpoch, endEpoch), in local
// time. Intervals are calendar-aligned (DST-safe: day/week boundaries are
// computed from local dates, not fixed millisecond steps).
export function intervalSequence(startEpoch, endEpoch, granularity) {
  const starter = STARTERS[granularity];
  if (!starter) throw new Error(`unknown granularity ${granularity}`);
  const out = [];
  let cursor = starter(new Date(startEpoch * 1000));
  const end = new Date(endEpoch * 1000);
  while (cursor.getTime() < end.getTime()) {
    const next = nextInterval(cursor, granularity);
    out.push({ start: Math.floor(cursor.getTime() / 1000), end: Math.floor(next.getTime() / 1000) });
    cursor = next;
  }
  return out;
}

export function granularityForSpan(spanMs) {
  if (spanMs <= 24 * HOUR_MS) return "hour";
  if (spanMs <= 31 * DAY_MS) return "day";
  if (spanMs <= 90 * DAY_MS) return "week";
  if (spanMs <= 2 * 365 * DAY_MS) return "month";
  if (spanMs <= 5 * 365 * DAY_MS) return "quarter";
  return "year";
}

// Adaptive granularity for the lifetime view, from the recorded span:
// under 48 hours: hour; under 90 days: day; under 3 years: month;
// otherwise year. Must stay in sync with lifetime_granularity()
// in common/usage_stats.py. Only the bucket width changes -
// grouping stays calendar-aligned and no data is dropped.
export function lifetimeGranularity(spanMs) {
  if (spanMs < 48 * HOUR_MS) return "hour";
  if (spanMs < 90 * DAY_MS) return "day";
  if (spanMs < 3 * 365.25 * DAY_MS) return "month";
  return "year";
}

const DRILL = { year: "month", quarter: "month", month: "day", week: "day", day: "hour", hour: null };

export function drillTarget(granularity) {
  return DRILL[granularity] ?? null;
}

export function fmtCount(n) {
  // Short form for totals, headers and model rows; exact values stay
  // available via tooltips and title attributes
  if (n === null || n === undefined) return "–";
  if (n >= 1e15) return `${(n / 1e15).toFixed(2)}Q`;
  if (n >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return n.toLocaleString();
}

export function fmtAxis(n, metric) {
  switch (metric) {
    case "hit_rate": return `${Math.round(n * 100)}%`;
    case "inference_seconds":
    case "busy_seconds": return fmtDuration(n);
    case "electricity":
    case "api_cost": return n.toFixed(2);
    case "gen_tps":
    case "prefill_tps": return n >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
    default: break;
  }
  if (n >= 1e15) return `${trim(n / 1e15)}Q`;
  if (n >= 1e12) return `${trim(n / 1e12)}T`;
  if (n >= 1e9) return `${trim(n / 1e9)}B`;
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e3) return `${trim(n / 1e3)}k`;
  return `${Math.round(n)}`;
}

export function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}

function trim(v) {
  return v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
}

// Nice axis ticks: 1/2/2.5/5 steps of a power of ten, at most `count`.
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return { ticks: [0], top: 1 };
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const steps = [1, 2, 2.5, 5, 10].map((m) => m * magnitude);
  let step = steps.find((s) => max / s <= count) ?? steps[steps.length - 1];
  const ticks = [];
  for (let v = 0; v <= max + step * 0.5; v += step) ticks.push(Math.round(v * 100) / 100);
  return { ticks, top: ticks[ticks.length - 1] };
}

// Stride so at most `maxLabels` x labels are drawn, without dropping data.
export function thinStride(count, maxLabels) {
  return Math.max(1, Math.ceil(count / Math.max(1, maxLabels)));
}

export function intervalLabel(startEpoch, granularity) {
  const d = new Date(startEpoch * 1000);
  switch (granularity) {
    case "hour": return `${String(d.getHours()).padStart(2, "0")}:00`;
    case "day": return `${d.getDate()}.${d.getMonth() + 1}.`;
    case "week": return `${d.getDate()}.${d.getMonth() + 1}.`;
    case "month": return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
    case "quarter": return `Q${Math.floor(d.getMonth() / 3) + 1}`;
    case "year": return `${d.getFullYear()}`;
    default: return "";
  }
}

// UTC offset of a local Date as "UTC+02:00" / "UTC-05:00"
function utcOffsetLabel(d) {
  const sign = -d.getTimezoneOffset() >= 0 ? "+" : "-";
  const total = Math.abs(d.getTimezoneOffset());
  return `UTC${sign}${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function intervalTitle(startEpoch, granularity) {
  const d = new Date(startEpoch * 1000);
  const date = d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  switch (granularity) {
    case "hour": {
      // End from the real next interval, so the two occurrences of
      // the repeated fall-back hour are told apart by offset
      const end = nextInterval(d, "hour");
      const startLabel = `${String(d.getHours()).padStart(2, "0")}:00 ${utcOffsetLabel(d)}`;
      const endLabel = `${String(end.getHours()).padStart(2, "0")}:00 ${utcOffsetLabel(end)}`;
      return `${date}, ${startLabel}–${endLabel}`;
    }
    case "day": return date;
    case "week": return `Week of ${date}`;
    case "month": return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    case "quarter": return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
    case "year": return `${d.getFullYear()}`;
    default: return date;
  }
}

// The full calendar period containing `epoch` (or the period starting
// at `epoch` when it is already aligned), as half-open [start, end)
// epoch seconds in local time. This is the single source of truth for
// calendar navigation, so frontend and backend agree on period bounds.
export function calendarPeriod(period, epoch) {
  const d = new Date(epoch * 1000);
  let start;
  switch (period) {
    case "today":
      start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      break;
    case "week":
      start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
      break;
    case "month":
      start = new Date(d.getFullYear(), d.getMonth(), 1);
      break;
    case "year":
      start = new Date(d.getFullYear(), 0, 1);
      break;
    default:
      throw new Error(`unknown calendar period ${period}`);
  }
  const next = nextInterval(start, period === "today" ? "day" : period);
  return { start: Math.floor(start.getTime() / 1000), end: Math.floor(next.getTime() / 1000) };
}

// The calendar period adjacent to the one containing `epoch`, shifted
// by `direction` whole periods (-1 previous, +1 next). Calendar
// arithmetic in local time, so DST, month lengths and leap years
// never shift or truncate a period.
export function shiftCalendarPeriod(period, epoch, direction) {
  const { start } = calendarPeriod(period, epoch);
  const d = new Date(start * 1000);
  let shifted;
  switch (period) {
    case "today": shifted = new Date(d.getFullYear(), d.getMonth(), d.getDate() + direction); break;
    case "week": shifted = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * direction); break;
    case "month": shifted = new Date(d.getFullYear(), d.getMonth() + direction, 1); break;
    case "year": shifted = new Date(d.getFullYear() + direction, 0, 1); break;
    default: throw new Error(`unknown calendar period ${period}`);
  }
  return calendarPeriod(period, Math.floor(shifted.getTime() / 1000));
}

// Human-readable label for a whole calendar period [start, end).
export function periodRangeLabel(period, startEpoch, endEpoch) {
  const fmt = (epoch) => new Date(epoch * 1000).toLocaleDateString(undefined, {
    day: "2-digit", month: "2-digit", year: "numeric",
  });
  const start = new Date(startEpoch * 1000);
  switch (period) {
    case "today":
      return start.toLocaleDateString(undefined, {
        weekday: "long", day: "2-digit", month: "2-digit", year: "numeric",
      });
    case "week": {
      // ISO week number of the Monday, computed manually (the `week`
      // format option is not honoured by all engines)
      const thursday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 3);
      const isoYearStart = new Date(thursday.getFullYear(), 0, 4);
      const isoYearMonday = new Date(isoYearStart.getFullYear(), isoYearStart.getMonth(),
        isoYearStart.getDate() - ((isoYearStart.getDay() + 6) % 7));
      const weekNo = 1 + Math.floor((thursday.getTime() - isoYearMonday.getTime()) / (7 * DAY_MS));
      return `KW ${String(weekNo).padStart(2, "0")} · ${fmt(startEpoch)}–${fmt(endEpoch - 1)}`;
    }
    case "month":
      return start.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    case "year":
      return `${start.getFullYear()}`;
    default:
      return `${fmt(startEpoch)} – ${fmt(endEpoch)}`;
  }
}

// Derived per-interval metrics, always from cumulative sums so rates stay
// weighted (never averages of averages).
export function derivedMetrics(p) {
  const cached = (p.cached_vram || 0) + (p.cached_ram || 0) + (p.cached_disk || 0);
  const input = p.input_tokens || 0;
  return {
    cached,
    hitRate: input ? cached / input : null,
    prefillTps: p.prefill_seconds > 0 ? (p.uncached || 0) / p.prefill_seconds : null,
    genTps: p.gen_seconds > 0 ? (p.output_tokens || 0) / p.gen_seconds : null,
    inferenceSeconds: (p.prefill_seconds || 0) + (p.gen_seconds || 0),
    requests: (p.requests || 0) + (p.failed || 0) + (p.aborted || 0),
  };
}

export function intervalCosts(p, settings) {
  if (!settings) return null;
  const cached = (p.cached_vram || 0) + (p.cached_ram || 0) + (p.cached_disk || 0);
  // Prefer the persistent busy time (de-duplicated across parallel
  // requests); fall back to the per-request sum for historical data
  const busy = p.busy_seconds != null
    ? p.busy_seconds
    : (p.prefill_seconds || 0) + (p.gen_seconds || 0);
  const hasElectricity = settings.power_watts != null
    && settings.electricity_price_per_kwh != null;
  const kwh = hasElectricity ? (busy / 3600) * settings.power_watts / 1000 : null;
  const electricity = hasElectricity ? kwh * settings.electricity_price_per_kwh : null;
  const hasApi = settings.api_price_input_per_million != null
    && settings.api_price_cached_per_million != null
    && settings.api_price_output_per_million != null;
  const api = hasApi
    ? (
      (p.uncached || 0) * settings.api_price_input_per_million
      + cached * settings.api_price_cached_per_million
      + (p.output_tokens || 0) * settings.api_price_output_per_million
    ) / 1_000_000
    : null;
  if (!hasElectricity && !hasApi) return null;
  return { electricity, kwh, api };
}
