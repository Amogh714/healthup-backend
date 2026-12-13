// Streaks for one habit, from the sorted "YYYY-MM-DD" strings it was ticked on.
//
// Rules:
//  - A day the habit is planned for (habit.days) and not ticked breaks the streak.
//  - A day it is not planned for never breaks it, and counts if it was ticked anyway.
//  - Today is still open: if today is planned and not ticked yet, the streak
//    carries on from yesterday instead of showing 0 all morning.
//
// Days are handled as UTC midnights so adding 24h always lands on the next date.

const DAY_MS = 24 * 60 * 60 * 1000;

const toMs = (day) => Date.parse(day); // "2026-10-03" is read as UTC midnight
const toDay = (ms) => new Date(ms).toISOString().slice(0, 10);

const computeStreaks = (doneDates, plannedDays, today) => {
  if (doneDates.length === 0) return { current: 0, longest: 0 };

  const done = new Set(doneDates);
  const planned = new Set(plannedDays);
  const isPlanned = (ms) => planned.has(new Date(ms).getUTCDay());

  // Longest: walk forward from the first tick to today.
  let longest = 0;
  let run = 0;
  for (let ms = toMs(doneDates[0]); ms <= toMs(today); ms += DAY_MS) {
    if (done.has(toDay(ms))) {
      run++;
      longest = Math.max(longest, run);
    } else if (isPlanned(ms)) {
      run = 0;
    }
  }

  // Current: walk backward from today until a planned day was missed.
  let current = 0;
  const first = toMs(doneDates[0]);
  for (let ms = toMs(today); ms >= first; ms -= DAY_MS) {
    if (done.has(toDay(ms))) {
      current++;
    } else if (isPlanned(ms) && ms !== toMs(today)) {
      break;
    }
  }

  return { current, longest };
};

module.exports = { computeStreaks };
