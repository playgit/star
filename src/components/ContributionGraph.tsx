import Link from "next/link";

const DAY_MS = 86400000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CELL = 11;
const GAP = 3;

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** count -> intensity level 0..4 (thresholds tuned for 1-10 sessions/day) */
function level(count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 5) return 3;
  return 4;
}

const LEVEL_VARS = ["var(--cell-0)", "var(--cell-1)", "var(--cell-2)", "var(--cell-3)", "var(--cell-4)"];

export function ContributionGraph({
  counts,
  from,
  to,
  linkDays = true,
  maxWeeks,
}: {
  counts: Map<string, number>;
  from: string;
  to: string;
  linkDays?: boolean;
  /** cap the window to the most recent N weeks (GitHub shows 53) */
  maxWeeks?: number;
}) {
  if (maxWeeks) {
    const floor = new Date(new Date(to + "T00:00:00Z").getTime() - maxWeeks * 7 * DAY_MS);
    const floorIso = iso(floor);
    if (from < floorIso) from = floorIso;
  }
  const start = new Date(from + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - start.getUTCDay()); // back to Sunday
  const end = new Date(to + "T00:00:00Z");

  const weeks: { date: string; count: number; inRange: boolean }[][] = [];
  let cursor = new Date(start);
  while (cursor <= end) {
    const week: { date: string; count: number; inRange: boolean }[] = [];
    for (let d = 0; d < 7; d++) {
      const dateStr = iso(cursor);
      week.push({
        date: dateStr,
        count: counts.get(dateStr) ?? 0,
        inRange: dateStr >= from && dateStr <= to,
      });
      cursor = new Date(cursor.getTime() + DAY_MS);
    }
    weeks.push(week);
  }

  // month label at each column where the month of its first day changes
  const monthLabels: { col: number; label: string }[] = [];
  let lastMonth = -1;
  let lastLabelCol = -10;
  weeks.forEach((week, i) => {
    const m = new Date(week[0].date + "T00:00:00Z").getUTCMonth();
    if (m !== lastMonth) {
      const y = new Date(week[0].date + "T00:00:00Z").getUTCFullYear();
      if (i - lastLabelCol >= 4) {
        monthLabels.push({ col: i, label: m === 0 || lastMonth === -1 ? `${MONTHS[m]} ’${String(y).slice(2)}` : MONTHS[m] });
        lastLabelCol = i;
      }
      lastMonth = m;
    }
  });

  const width = weeks.length * (CELL + GAP) - GAP;

  return (
    <div className="overflow-x-auto pb-1">
      <div style={{ width, minWidth: width }}>
        <div className="relative h-4 text-[10px] text-ink-3" style={{ width }}>
          {monthLabels.map((m) => (
            <span key={m.col} className="absolute" style={{ left: m.col * (CELL + GAP) }}>
              {m.label}
            </span>
          ))}
        </div>
        <div className="flex" style={{ gap: GAP }}>
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-col" style={{ gap: GAP }}>
              {week.map((day) => {
                const style = {
                  width: CELL,
                  height: CELL,
                  borderRadius: 3,
                  background: day.inRange ? LEVEL_VARS[level(day.count)] : "transparent",
                };
                const tip = `${day.date} — ${day.count} session${day.count === 1 ? "" : "s"}`;
                if (day.inRange && day.count > 0 && linkDays) {
                  return (
                    <Link key={day.date} href={`/day/${day.date}`} data-tip={tip} className="tip block transition-transform hover:scale-125" style={style} />
                  );
                }
                return <div key={day.date} data-tip={day.inRange ? tip : undefined} className={day.inRange ? "tip" : ""} style={style} />;
              })}
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-end gap-1.5 text-[10px] text-ink-3">
          <span>Less</span>
          {LEVEL_VARS.map((v) => (
            <span key={v} style={{ width: CELL, height: CELL, borderRadius: 3, background: v }} />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}
