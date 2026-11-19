const { usersDb, getContentDb } = require('../db/connection');

/**
 * Returns YYYY-MM-DD string in Asia/Kolkata (IST) timezone
 */
function getISTDateString(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Compute candidate current streak and best streak in IST days
 */
function computeStreaks(userAttempts) {
  if (!userAttempts || userAttempts.length === 0) {
    return { currentStreak: 0, bestStreak: 0, activeDaysCount: 0 };
  }

  // Collect unique IST dates where user completed at least 1 test
  const istDateSet = new Set();
  for (const a of userAttempts) {
    const istDate = getISTDateString(a.submitted_at || a.started_at);
    istDateSet.add(istDate);
  }

  const sortedDates = Array.from(istDateSet).sort(); // Ascending 'YYYY-MM-DD'
  if (sortedDates.length === 0) {
    return { currentStreak: 0, bestStreak: 0, activeDaysCount: 0 };
  }

  let bestStreak = 1;
  let tempStreak = 1;

  for (let i = 1; i < sortedDates.length; i++) {
    const prev = new Date(sortedDates[i - 1] + 'T00:00:00+05:30');
    const curr = new Date(sortedDates[i] + 'T00:00:00+05:30');
    const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));

    if (diffDays === 1) {
      tempStreak++;
      if (tempStreak > bestStreak) bestStreak = tempStreak;
    } else {
      tempStreak = 1;
    }
  }

  // Calculate current streak relative to today in IST
  const todayIST = getISTDateString();
  const yesterdayIST = getISTDateString(Date.now() - 24 * 60 * 60 * 1000);

  let currentStreak = 0;
  if (istDateSet.has(todayIST) || istDateSet.has(yesterdayIST)) {
    // Walk backwards from latest active day
    let checkDate = istDateSet.has(todayIST) ? new Date(todayIST + 'T00:00:00+05:30') : new Date(yesterdayIST + 'T00:00:00+05:30');
    while (true) {
      const dateStr = getISTDateString(checkDate);
      if (istDateSet.has(dateStr)) {
        currentStreak++;
        checkDate = new Date(checkDate.getTime() - 24 * 60 * 60 * 1000);
      } else {
        break;
      }
    }
  }

  return {
    currentStreak,
    bestStreak,
    activeDaysCount: sortedDates.length,
  };
}

/**
 * Mid-rank Percentile Formula:
 *   percentile = ((strictlyBelow + 0.5 * ties) / N) * 100
 *
 * If N < 3 active peers, returns null (indicating "not enough data" for statistical validity).
 * For N >= 3, calculates standard competition mid-rank percentile rounded to 1 decimal place.
 */
function computePercentile(scoreList, myScore) {
  if (!Array.isArray(scoreList)) return null;
  const N = scoreList.length;
  if (N < 3) return null; // "not enough data" when fewer than 3 active peers

  const strictlyBelow = scoreList.filter((s) => s < myScore).length;
  const ties = scoreList.filter((s) => s === myScore).length;
  return Number((((strictlyBelow + 0.5 * ties) / N) * 100).toFixed(1));
}

/**
 * CSV injection sanitizer
 * Prefixes cells beginning with =, +, -, @, \t, \r with single quote '
 */
function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str.replace(/"/g, '""')}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

module.exports = {
  getISTDateString,
  computeStreaks,
  computePercentile,
  sanitizeCsvCell,
};
