"use client";

import { formatShortDate } from "@/lib/dates";
import { dateForDay, fitLabel, weekdayLabel, type BestDayAnswer, type DayFit } from "@/lib/routes/best-day";

// One line: "You're closest on Mondays (7 regular stops, closest 0.3 mi away)."
export function ClosestDay({ fits }: { fits: DayFit[] }) {
  if (fits.length === 0) return null;
  return (
    <span data-testid="closest-day">
      You&apos;re closest on <b>{weekdayLabel(fits[0].weekday)}s</b> ({fitLabel(fits[0])}).
    </span>
  );
}

// Under a new customer's address: their closest day as soon as it's known, so it can be
// offered while they're still on the phone.
export function BestDayNote({ answer, looking }: { answer?: BestDayAnswer; looking: boolean }) {
  if (looking) {
    return (
      <div className="hint" role="status">
        Finding your closest day…
      </div>
    );
  }
  if (!answer || (answer.fits.length === 0 && !answer.problem)) return null;
  return (
    <div className="hint" role="status">
      {answer.problem ?? <ClosestDay fits={answer.fits} />}
    </div>
  );
}

// Under a repeat service's first visit: the days you're already near this address, closest
// first. Tapping one picks that day.
export function BestDays({ fits, startDate, today, onPick }: { fits: DayFit[]; startDate: string; today: string; onPick: (date: string) => void }) {
  return (
    <div className="best-days" role="group" aria-label="Best day for this address">
      <div className="best-days-title">Best day for this address</div>
      {fits.map((fit, i) => {
        const date = dateForDay(fit.weekday, startDate, today);
        const on = date === startDate;
        return (
          <button key={fit.weekday} type="button" className={`best-day${on ? " on" : ""}`} aria-pressed={on} onClick={() => onPick(date)}>
            <span className="best-day-name">
              <b>{weekdayLabel(fit.weekday)}</b> {i === 0 && <span className="best-day-tag">Closest</span>}
              <span className="best-day-date">{formatShortDate(date).split(", ")[1]}</span>
            </span>
            <span className="best-day-why">{fitLabel(fit)}</span>
          </button>
        );
      })}
    </div>
  );
}
