(function (root) {
  'use strict';
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function eachDate(from, to, fn) {
    if (!from || !to || from > to) return;
    for (let date = from; date <= to; date = root.TickTrackStorage.addDays(date, 1)) fn(date);
  }
  function statusFor(date, activity, data, today) {
    const entry = data.days[date] && data.days[date][activity.id];
    let saved = entry;
    if (!saved) {
      const store = root.TickTrackStorage;
      if (!store.scheduled(activity, date) || date < data.startDate) return null;
      saved = { status: 'pending' };
    }
    if (saved.status === 'pending') return date < today ? 'missed' : 'pending';
    if (saved.status === 'missed' && date >= today) return 'pending';
    return saved.status;
  }
  function activityForDate(date, activity, data) {
    const entry = data.days[date] && data.days[date][activity.id];
    if (entry) return entry;
    if (!root.TickTrackStorage.scheduled(activity, date) || date < data.startDate) return null;
    return { scheduled: true, status: 'pending', target: activity.target, name: activity.name, category: activity.category };
  }
  function makeRows(from, to, data, today, filter) {
    const activities = data.activities.filter(activity => !filter.activityId || filter.activityId === activity.id)
      .filter(activity => !filter.category || (activity.category === filter.category || Object.values(data.days).some(entries => entries[activity.id] && entries[activity.id].category === filter.category)));
    const rows = [];
    eachDate(from, to < today ? to : today, date => {
      const items = [];
      for (const activity of activities) {
        const entry = activityForDate(date, activity, data);
        if (!entry) continue;
        const category = entry.category || activity.category;
        if (filter.category && category !== filter.category) continue;
        const status = statusFor(date, activity, data, today);
        if (!status) continue;
        items.push({ id: activity.id, activity, entry, status, category });
      }
      rows.push({ date, items });
    });
    return rows;
  }
  function summarize(rows) {
    let done = 0, missed = 0, skipped = 0, pending = 0;
    const byDay = rows.map(row => {
      let d = 0, m = 0, s = 0, p = 0;
      for (const item of row.items) {
        if (item.status === 'done') d++;
        else if (item.status === 'missed') m++;
        else if (item.status === 'skipped') s++;
        else if (item.status === 'pending') p++;
      }
      done += d; missed += m; skipped += s; pending += p;
      const scheduled = d + m + p;
      return { date: row.date, done: d, missed: m, skipped: s, pending: p, scheduled, rate: scheduled ? d / scheduled * 100 : null };
    });
    const scheduled = done + missed + pending;
    return { done, missed, skipped, pending, scheduled, eligibleClosed: done + missed, rate: scheduled ? done / scheduled * 100 : null, byDay };
  }
  function period(from, to, data, today, filter = {}) {
    const rows = makeRows(from, to, data, today, filter);
    const totals = summarize(rows);
    const activeDays = totals.byDay.filter(day => day.scheduled > 0).length;
    return Object.assign(totals, { rows, activeDays, average: activeDays ? totals.done / activeDays : null });
  }
  function comparePeriods(from, to, data, today, filter = {}) {
    const current = period(from, to, data, today, filter);
    const effectiveTo = to < today ? to : today;
    if (from > effectiveTo) return { current, previous: null, delta: null };
    const length = Math.round((root.TickTrackStorage.fromISO(effectiveTo) - root.TickTrackStorage.fromISO(from)) / 86400000) + 1;
    const prevTo = root.TickTrackStorage.addDays(from, -1);
    const prevFrom = root.TickTrackStorage.addDays(prevTo, -(length - 1));
    const previous = period(prevFrom, prevTo, data, today, filter);
    return { current, previous, delta: current.rate === null || previous.rate === null ? null : current.rate - previous.rate };
  }
  function activityStats(from, to, data, today) {
    return data.activities.map(activity => {
      let done = 0, missed = 0, skipped = 0, pending = 0, longest = 0, run = 0;
      eachDate(from, to < today ? to : today, date => {
        const status = statusFor(date, activity, data, today);
        if (status === 'done') { done++; run++; longest = Math.max(longest, run); }
        else if (status === 'skipped') skipped++;
        else if (status === 'missed') { missed++; run = 0; }
        else if (status === 'pending') pending++;
      });
      let current = 0;
      if (!activity.archivedAt) {
        for (let date = today; date >= from && date >= data.startDate; date = root.TickTrackStorage.addDays(date, -1)) {
          const status = statusFor(date, activity, data, today);
          if (status === 'done') current++;
          else if (status === 'skipped' || status === 'pending') continue;
          else if (status === 'missed') break;
        }
      }
      const eligible = done + missed;
      return { activity, done, missed, skipped, pending, eligible, rate: eligible ? done / eligible * 100 : null, current, longest };
    });
  }
  function weekdayStats(rows) {
    return days.map((name, weekday) => {
      let done = 0, missed = 0;
      for (const row of rows) if (root.TickTrackStorage.fromISO(row.date).getDay() === weekday) {
        for (const item of row.items) { if (item.status === 'done') done++; if (item.status === 'missed') missed++; }
      }
      const total = done + missed;
      return { name, done, missed, total, rate: total ? done / total * 100 : null };
    });
  }
  function suggestion(summary, activityRows, weekRows) {
    const withEnough = activityRows.filter(row => row.eligible >= 3 && !row.activity.archivedAt);
    if (summary.eligibleClosed + summary.pending < 4) return 'A few check-ins will make your patterns clearer. Start with the easiest activity to keep the habit light.';
    const weakest = withEnough.slice().sort((a, b) => a.rate - b.rate)[0];
    if (weakest && weakest.rate < 60) return `Try making “${weakest.activity.name}” smaller on busy days. It has been the hardest activity to fit in lately.`;
    const weekdays = weekdayStats(weekRows).filter(day => day.total >= 2).sort((a, b) => a.rate - b.rate);
    if (weekdays[0] && weekdays[weekdays.length - 1] && weekdays[weekdays.length - 1].rate - weekdays[0].rate >= 25) return `${weekdays[0].name} is your lightest day. A shorter version of one activity could help it feel easier.`;
    const strongest = withEnough.slice().sort((a, b) => b.rate - a.rate)[0];
    if (strongest) return `You’re showing up for “${strongest.activity.name}”. Pair another small activity with that same routine.`;
    return 'Keep your routine small and steady. Your next check-in will sharpen this suggestion.';
  }
  function insights(from, to, data, today, filter = {}) {
    const result = period(from, to, data, today, filter);
    const activities = activityStats(from, to, data, today);
    const streaks = activityStats(data.startDate, today, data, today);
    const weekdays = weekdayStats(result.rows);
    const closedWeekdays = weekdays.filter(day => day.total > 0);
    const consistent = activities.filter(row => row.eligible > 0).slice().sort((a, b) => b.rate - a.rate)[0] || null;
    const mostMissed = activities.filter(row => row.missed > 0).slice().sort((a, b) => b.missed - a.missed)[0] || null;
    const bestDay = closedWeekdays.slice().sort((a, b) => b.rate - a.rate)[0] || null;
    const weakDay = closedWeekdays.slice().sort((a, b) => a.rate - b.rate)[0] || null;
    return Object.assign(result, { activities, streaks, weekdays, consistent, mostMissed, bestDay, weakDay, suggestion: suggestion(result, activities, result.rows) });
  }
  function groupBars(rows, group) {
    const map = new Map();
    function keyFor(item, date) {
      if (group === 'weekday') return days[root.TickTrackStorage.fromISO(date).getDay()];
      if (group === 'activity') return item.entry.name || item.activity.name;
      if (group === 'category') return item.category || item.activity.category || 'Other';
      if (group === 'week') {
        const d = root.TickTrackStorage.fromISO(date);
        const weekStart = new Date(d); weekStart.setDate(d.getDate() - ((d.getDay() + 6) % 7));
        return root.TickTrackStorage.localDate(weekStart);
      }
      return date.slice(0, 7);
    }
    for (const row of rows) for (const item of row.items) {
      if (!['done', 'missed', 'pending'].includes(item.status)) continue;
      const key = keyFor(item, row.date);
      if (!map.has(key)) map.set(key, { label: key, done: 0, total: 0 });
      const value = map.get(key); value.total++;
      if (item.status === 'done') value.done++;
    }
    const values = [...map.values()];
    if (group === 'weekday') values.sort((a, b) => days.indexOf(a.label) - days.indexOf(b.label));
    if (group === 'month') values.sort((a, b) => a.label.localeCompare(b.label));
    return values.map(value => Object.assign(value, { rate: value.total ? value.done / value.total * 100 : null }));
  }
  function targetRows(rows, activity) {
    if (!activity || !activity.target) return [];
    const values = [];
    for (const row of rows) for (const item of row.items) if (item.id === activity.id && item.status !== 'skipped') {
      const target = item.entry.target || activity.target;
      if (!target) continue;
      values.push({ date: row.date, planned: target.amount, actual: item.status === 'done' ? (Number.isFinite(item.entry.amount) ? item.entry.amount : target.amount) : 0, unit: target.unit });
    }
    return values;
  }
  root.TickTrackCalculations = { statusFor, activityForDate, makeRows, period, comparePeriods, activityStats, weekdayStats, insights, groupBars, targetRows, days };
})(typeof window !== 'undefined' ? window : globalThis);
