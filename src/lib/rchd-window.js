import { moscowClock } from './rchd-honor.js';

const OPEN_SUNDAY_MINUTES = 22 * 60;
const CLOSE_WEDNESDAY_MINUTES = 15 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isRchdSignupOpen(now = new Date()) {
  const clock = moscowClock(now);
  if (clock.day === 0) return clock.minutes >= OPEN_SUNDAY_MINUTES;
  if (clock.day === 1 || clock.day === 2) return true;
  if (clock.day === 3) return clock.minutes < CLOSE_WEDNESDAY_MINUTES;
  return false;
}

export function nextRchdSignupOpening(now = new Date()) {
  const clock = moscowClock(now);
  let days = 0;

  if (clock.day === 0) {
    days = clock.minutes < OPEN_SUNDAY_MINUTES ? 0 : 7;
  } else if (clock.day === 1 || clock.day === 2) {
    days = 0;
  } else if (clock.day === 3) {
    days = clock.minutes < CLOSE_WEDNESDAY_MINUTES ? 0 : 4;
  } else {
    days = (7 - clock.day) % 7;
  }

  const msk = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(
      msk.getUTCFullYear(),
      msk.getUTCMonth(),
      msk.getUTCDate() + days,
      19,
      0,
      0,
    ),
  );
}
