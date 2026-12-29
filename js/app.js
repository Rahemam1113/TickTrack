(function () {
  'use strict';
  const Store = window.TickTrackStorage;
  const Calc = window.TickTrackCalculations;
  const $ = (selector, parent = document) => parent.querySelector(selector);
  const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
  let today = Store.localDate();
  const screenHost = $('#screen');
  const activityDialog = $('#activity-dialog');
  const skipDialog = $('#skip-dialog');
  const activityForm = $('#activity-form');
  const toastNode = $('#toast');
  let activeScreen = 'today';
  let historyMonth = today >= Store.START_DATE ? today.slice(0, 7) : '2027-01';
  let historySelected = today >= Store.START_DATE ? today : '2027-01-01';
  let chart = null;
  let chartLoadPromise = null;
  let toastTimeout = null;
  let insightFilters = { range: 'year', from: '', to: '', activityId: '', category: '', view: 'line', targetId: '' };

  const escapeHTML = value => String(value == null ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const dateLabel = (iso, options = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) => Store.fromISO(iso).toLocaleDateString(undefined, options);
  const shortDate = iso => Store.fromISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const isFuture = date => date > today;
  const isPast = date => date < today;
  const fmtRate = rate => rate == null || !Number.isFinite(rate) ? '—' : `${Math.round(rate)}%`;
  const fmtAmount = (amount, unit) => `${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit ? ` ${escapeHTML(unit)}` : ''}`;
  function notify(message) {
    toastNode.textContent = message;
    toastNode.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toastNode.classList.remove('show'), 2600);
  }
  function setTheme(theme) {
    const chosen = theme === 'dark' ? 'dark' : 'light';
    document.body.dataset.theme = chosen;
    document.querySelector('meta[name="theme-color"]').content = chosen === 'dark' ? '#151d19' : '#f6f5f0';
    $('#theme-toggle').setAttribute('aria-label', chosen === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    Store.setTheme(chosen);
    if (activeScreen === 'insights') renderInsights();
  }
  function getStatus(date, activity) { return Calc.statusFor(date, activity, Store.data, today); }
  function listDue(date) {
    return Store.due(date).map(({ activity, entry }) => ({ activity, entry, status: getStatus(date, activity) }));
  }
  function categoryText(activity) {
    const target = activity.target ? ` · Target ${fmtAmount(activity.target.amount, activity.target.unit)}` : '';
    return `${activity.category || 'Other'} · ${activity.weekdays.map(day => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day]).join(', ')}${target}`;
  }
  function renderStatus(status) {
    const labels = { done: 'Done', missed: 'Missed', skipped: 'Skipped', pending: 'Not yet' };
    const symbol = { done: '✓', missed: '!', skipped: '↷', pending: '○' }[status] || '○';
    return `<span class="status-pill ${status}" aria-label="${labels[status] || status}">${symbol} ${labels[status] || status}</span>`;
  }
  function activityCard({ activity, entry, status }, date, mode = 'today') {
    const target = entry.target || activity.target;
    const isDone = status === 'done';
    const symbol = isDone ? '✓' : status === 'skipped' ? '↷' : status === 'missed' ? '!' : '+';
    const buttonLabel = isDone ? `Undo ${activity.name}` : status === 'missed' ? `Mark ${activity.name} done` : status === 'skipped' ? `${activity.name} was skipped` : `Mark ${activity.name} done`;
    let actions = '';
    if (mode === 'today') {
      if (target) {
        actions = `<div class="card-actions"><div class="amount-entry"><label class="sr-only" for="amount-${escapeHTML(activity.id)}">Actual ${escapeHTML(target.unit || 'amount')} for ${escapeHTML(activity.name)}</label><input id="amount-${escapeHTML(activity.id)}" type="number" min="0" step="any" inputmode="decimal" value="${entry.amount !== undefined ? escapeHTML(entry.amount) : ''}" placeholder="${escapeHTML(target.amount)}" ${isDone ? 'aria-describedby="amount-help-' + escapeHTML(activity.id) + '"' : ''}><span class="unit-label">${escapeHTML(target.unit || 'amount')}</span><button class="button button-primary button-small" data-action="amount-done" data-id="${escapeHTML(activity.id)}">${isDone ? 'Update' : 'Save & tick'}</button></div><span id="amount-help-${escapeHTML(activity.id)}" class="sr-only">Target ${fmtAmount(target.amount, target.unit)}</span>${isDone || status === 'skipped' ? `<button class="text-action" data-action="undo" data-id="${escapeHTML(activity.id)}">${isDone ? 'Undo completion' : 'Undo skip'}</button>` : `<button class="text-action" data-action="skip" data-id="${escapeHTML(activity.id)}">Skip with reason</button>`}</div>`;
      } else if (status === 'skipped') {
        actions = `<div class="card-actions"><span class="quiet-copy">${escapeHTML(entry.reason || 'Skipped today')}</span><button class="text-action" data-action="undo" data-id="${escapeHTML(activity.id)}">Undo skip</button></div>`;
      } else {
        actions = `<div class="card-actions">${status === 'done' ? `<button class="text-action" data-action="undo" data-id="${escapeHTML(activity.id)}">Undo</button>` : `<button class="text-action" data-action="skip" data-id="${escapeHTML(activity.id)}">Skip with reason</button>`}</div>`;
      }
    } else {
      if (target) {
        actions = `<div class="card-actions"><div class="amount-entry"><label class="sr-only" for="amount-${escapeHTML(activity.id)}">Actual ${escapeHTML(target.unit || 'amount')} for ${escapeHTML(activity.name)}</label><input id="amount-${escapeHTML(activity.id)}" type="number" min="0" step="any" inputmode="decimal" value="${entry.amount !== undefined ? escapeHTML(entry.amount) : ''}" placeholder="${escapeHTML(target.amount)}"><span class="unit-label">${escapeHTML(target.unit || 'amount')}</span><button class="button button-primary button-small" data-action="amount-done" data-id="${escapeHTML(activity.id)}" data-date="${date}">${isDone ? 'Update' : 'Save & tick'}</button>${isDone ? `<button class="text-action" data-action="undo" data-id="${escapeHTML(activity.id)}" data-date="${date}">Undo</button>` : ''}<button class="text-action" data-action="skip" data-id="${escapeHTML(activity.id)}" data-date="${date}">Skip with reason</button></div></div>`;
      } else {
        actions = `<div class="history-item-actions">${status === 'done' ? `<button class="button button-quiet button-small" data-action="undo" data-id="${escapeHTML(activity.id)}" data-date="${date}">Undo</button>` : `<button class="button button-primary button-small" data-action="history-done" data-id="${escapeHTML(activity.id)}" data-date="${date}">Mark done</button>`}${status === 'skipped' ? `<button class="text-action" data-action="history-unskip" data-id="${escapeHTML(activity.id)}" data-date="${date}">Restore</button>` : ''}<button class="text-action" data-action="skip" data-id="${escapeHTML(activity.id)}" data-date="${date}">Skip with reason</button></div>`;
      }
    }
    return `<article class="activity-card" data-activity="${escapeHTML(activity.id)}"><div class="activity-main"><button type="button" class="check-button ${isDone ? 'done' : status === 'skipped' ? 'skipped' : ''}" data-action="${target ? 'focus-amount' : (isDone ? 'undo' : 'done')}" data-id="${escapeHTML(activity.id)}" ${status === 'skipped' ? 'disabled' : ''} aria-label="${escapeHTML(buttonLabel)}" aria-pressed="${isDone}">${symbol}</button><div class="activity-copy"><div class="activity-title-line"><h3>${escapeHTML(entry.name || activity.name)}</h3>${renderStatus(status)}</div><p>${escapeHTML(entry.category || activity.category || 'Other')}${target ? ` · Target ${fmtAmount(target.amount, target.unit)}` : ''}</p></div></div>${actions}</article>`;
  }
  function renderToday() {
    const trackingStarted = today >= Store.START_DATE;
    if (!trackingStarted) {
      screenHost.innerHTML = `<section class="screen-heading"><div><p class="eyebrow">YOUR DAILY SPACE</p><h1>Today</h1><p>Get your activities ready before your first tick.</p></div></section><section class="start-card"><div class="empty-illustration" aria-hidden="true">✳</div><h2>Your first day is nearly here</h2><p>TickTrack starts on <strong>January 1, 2027</strong>. You can personalize your activities now. Your daily check-in will appear here when tracking begins.</p><button class="button button-primary" data-action="go-activities">Set up activities</button></section>`;
      return;
    }
    const due = listDue(today);
    const done = due.filter(item => item.status === 'done').length;
    const skipped = due.filter(item => item.status === 'skipped').length;
    const scheduled = due.length - skipped;
    const rate = scheduled ? Math.round(done / scheduled * 100) : 0;
    let intro = due.length ? (done === due.length ? 'You showed up for everything today.' : 'A little progress is plenty.') : 'A little breathing room in your routine.';
    let content;
    if (!due.length) {
      content = `<section class="empty-card"><div class="empty-illustration" aria-hidden="true">☀</div><h2>Nothing scheduled today</h2><p>Enjoy the space, or choose a small activity for another day.</p><button class="button button-quiet" data-action="go-activities">View activities</button></section>`;
    } else {
      content = `<div class="activity-list">${due.map(item => activityCard(item, today, 'today')).join('')}</div>`;
    }
    screenHost.innerHTML = `<section class="screen-heading"><div><p class="eyebrow">${dateLabel(today, { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase()}</p><h1>Today</h1><p>${intro}</p></div></section><section class="hero-card"><div class="hero-top"><div><h2>Your daily progress</h2><p>${scheduled === 0 ? 'No open activities left to count today.' : `${done} of ${scheduled} ${scheduled === 1 ? 'activity' : 'activities'} completed`}</p></div><span class="progress-copy">${scheduled ? `${rate}%` : '✓'}</span></div><div class="progress-track" role="progressbar" aria-label="Today’s completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${scheduled ? rate : 100}"><div class="progress-fill" style="width:${scheduled ? rate : 100}%"></div></div><p class="progress-caption">${skipped ? `${skipped} skipped · ` : ''}${due.length ? `${Math.max(0, scheduled - done)} left for today` : 'Your routine is yours to shape'}</p></section><div class="section-row"><h2>Due today</h2><span class="quiet-copy">${due.length} ${due.length === 1 ? 'activity' : 'activities'}</span></div>${content}`;
  }
  function renderActivities() {
    const active = Store.activeActivities();
    const archived = Store.data.activities.filter(activity => activity.archivedAt);
    const activeHTML = active.length ? `<div class="activity-management-list">${active.map(activity => `<article class="management-card"><span class="category-dot" aria-hidden="true"></span><div class="management-copy"><h3>${escapeHTML(activity.name)}</h3><p>${escapeHTML(categoryText(activity))}</p></div><div class="management-actions"><button class="small-icon" data-action="edit-activity" data-id="${escapeHTML(activity.id)}" aria-label="Edit ${escapeHTML(activity.name)}">✎</button><button class="small-icon danger" data-action="archive-activity" data-id="${escapeHTML(activity.id)}" aria-label="Archive ${escapeHTML(activity.name)}">⌑</button></div></article>`).join('')}</div>` : `<div class="empty-card"><div class="empty-illustration" aria-hidden="true">☘</div><h2>A fresh start</h2><p>Add one small activity you’d like to make room for. You can change it any time.</p></div>`;
    const archivedHTML = archived.length ? `<div class="section-row"><h2>Archived</h2><span class="quiet-copy">Past records stay in your history</span></div><div class="activity-management-list">${archived.map(activity => `<article class="management-card"><span class="category-dot" aria-hidden="true"></span><div class="management-copy"><h3>${escapeHTML(activity.name)}</h3><p>Archived ${escapeHTML(dateLabel(Store.addDays(activity.archivedAt, -1), { month: 'short', day: 'numeric', year: 'numeric' }))}</p></div></article>`).join('')}</div>` : '';
    screenHost.innerHTML = `<section class="screen-heading"><div><p class="eyebrow">BUILD YOUR ROUTINE</p><h1>Activities</h1><p>Keep each one clear, small, and easy to tick.</p></div><button class="button button-primary" data-action="new-activity">＋ Add activity</button></section>${activeHTML}${archivedHTML}<div class="tools-row"><button class="button button-quiet" data-action="export">↓ Export backup</button><button class="button button-quiet" data-action="import">↑ Import backup</button></div><p class="quiet-copy" style="margin-top:10px">Your data stays on this device. Export a backup before changing devices.</p>`;
  }
  function monthInfo(month) {
    const [year, monthIndex] = month.split('-').map(Number);
    const first = new Date(year, monthIndex - 1, 1, 12);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(year, monthIndex, 0).getDate();
    return { year, monthIndex, offset, count, cells: Math.ceil((offset + count) / 7) * 7 };
  }
  function historyDayItems(date) {
    if (date < Store.START_DATE) return [];
    const result = [];
    for (const activity of Store.data.activities) {
      const entry = Calc.activityForDate(date, activity, Store.data);
      if (entry) result.push({ activity, entry, status: getStatus(date, activity) });
    }
    return result;
  }
  function renderHistory() {
    const info = monthInfo(historyMonth);
    const first = `${historyMonth}-01`;
    const cells = [];
    const displayDate = Store.fromISO(first);
    displayDate.setDate(1 - info.offset);
    for (let index = 0; index < info.cells; index++) {
      const date = Store.localDate(displayDate);
      const items = historyDayItems(date);
      const inMonth = date.slice(0, 7) === historyMonth;
      const dots = items.slice(0, 5).map(item => `<i class="day-dot ${item.status}" aria-hidden="true"></i>`).join('');
      const summary = items.length ? items.map(item => `${item.entry.name || item.activity.name}: ${item.status}`).join(', ') : (date >= Store.START_DATE ? 'No activity scheduled' : 'Before tracking started');
      const classNames = ['calendar-day', inMonth ? '' : 'outside', date === historySelected ? 'selected' : '', date === today ? 'today' : '', isFuture(date) ? 'future' : ''].filter(Boolean).join(' ');
      cells.push(`<button type="button" class="${classNames}" data-action="select-day" data-date="${date}" aria-label="${escapeHTML(dateLabel(date))}. ${escapeHTML(summary)}"><span class="day-number">${displayDate.getDate()}</span><span class="day-dots" aria-hidden="true">${dots}</span></button>`);
      displayDate.setDate(displayDate.getDate() + 1);
    }
    const [year, month] = historyMonth.split('-').map(Number);
    const label = new Date(year, month - 1, 1, 12).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const items = historyDayItems(historySelected);
    const detail = historySelected > today ? `<div class="empty-card"><h2>That day is still ahead</h2><p>Past and today’s check-ins can be edited here.</p></div>` : !items.length ? `<div class="empty-card"><h2>${historySelected < Store.START_DATE ? 'Tracking begins January 1, 2027' : 'A clear day'}</h2><p>${historySelected < Store.START_DATE ? 'Your calendar will begin filling in from your first day.' : 'No activities were scheduled for this day.'}</p></div>` : `<div class="activity-list">${items.map(item => activityCard(item, historySelected, 'history')).join('')}</div>`;
    screenHost.innerHTML = `<section class="screen-heading"><div><p class="eyebrow">LOOK BACK, ADJUST, KEEP GOING</p><h1>History</h1><p>Tap a day to review or update a check-in.</p></div><div class="history-toolbar"><button class="icon-button" data-action="month-prev" aria-label="Previous month">‹</button><span class="month-label">${label}</span><button class="icon-button" data-action="month-next" aria-label="Next month">›</button></div></section><div class="calendar-card"><div class="calendar-weekdays" aria-hidden="true">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => `<span>${name}</span>`).join('')}</div><div class="calendar-grid">${cells.join('')}</div><div class="calendar-legend"><span class="legend-item"><i class="day-dot done"></i>Done</span><span class="legend-item"><i class="day-dot missed"></i>Missed</span><span class="legend-item"><i class="day-dot skipped"></i>Skipped</span><span class="legend-item"><i class="day-dot pending"></i>Not yet</span></div></div><section class="day-detail"><div class="day-detail-head"><h2>${dateLabel(historySelected, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h2>${historySelected === today ? '<span class="status-pill pending">Today</span>' : ''}</div>${detail}</section>`;
  }
  function rangeForFilters() {
    let from, to;
    if (insightFilters.range === 'custom') {
      from = insightFilters.from || today;
      to = insightFilters.to || today;
      if (from > to) [from, to] = [to, from];
    } else if (insightFilters.range === 'week') {
      const day = Store.fromISO(today).getDay();
      from = Store.addDays(today, -((day + 6) % 7)); to = Store.addDays(from, 6);
    } else if (insightFilters.range === 'month') {
      from = `${today.slice(0, 7)}-01`;
      const date = Store.fromISO(from); date.setMonth(date.getMonth() + 1); date.setDate(0); to = Store.localDate(date);
    } else {
      from = `${today.slice(0, 4)}-01-01`; to = `${today.slice(0, 4)}-12-31`;
    }
    return { from, to };
  }
  function allCategories() {
    const values = new Set(Store.data.activities.map(activity => activity.category || 'Other'));
    for (const day of Object.values(Store.data.days)) for (const entry of Object.values(day)) if (entry.category) values.add(entry.category);
    return [...values].sort((a, b) => a.localeCompare(b));
  }
  function filterOptions() {
    const activityOptions = Store.data.activities.map(activity => `<option value="${escapeHTML(activity.id)}" ${insightFilters.activityId === activity.id ? 'selected' : ''}>${escapeHTML(activity.name)}${activity.archivedAt ? ' (archived)' : ''}</option>`).join('');
    const categories = allCategories().map(category => `<option value="${escapeHTML(category)}" ${insightFilters.category === category ? 'selected' : ''}>${escapeHTML(category)}</option>`).join('');
    const targetActivities = Store.data.activities.filter(activity => activity.target || Object.values(Store.data.days).some(day => day[activity.id] && day[activity.id].target));
    if (!insightFilters.targetId && targetActivities[0]) insightFilters.targetId = targetActivities[0].id;
    const targetOptions = targetActivities.map(activity => `<option value="${escapeHTML(activity.id)}" ${insightFilters.targetId === activity.id ? 'selected' : ''}>${escapeHTML(activity.name)}</option>`).join('');
    return { activityOptions, categories, targetOptions };
  }
  function periodCopy(from, to) { return `${shortDate(from)} – ${shortDate(to)}`; }
  function statMarkup(label, value, caption = '') { return `<article class="stat-card"><div class="stat-label">${label}</div><div class="stat-value">${value}</div>${caption ? `<div class="stat-change">${caption}</div>` : ''}</article>`; }
  function renderInsights() {
    const { from, to } = rangeForFilters();
    const filter = { activityId: insightFilters.activityId, category: insightFilters.category };
    const info = Calc.insights(from, to, Store.data, today, filter);
    const compare = Calc.comparePeriods(from, to, Store.data, today, filter);
    const change = compare.delta == null ? 'Previous period needs more data' : `${compare.delta >= 0 ? '↑' : '↓'} ${Math.abs(Math.round(compare.delta))} pts vs previous period`;
    const activityRate = info.consistent ? `${escapeHTML(info.consistent.activity.name)} · ${fmtRate(info.consistent.rate)}` : 'Not enough data';
    const missedText = info.mostMissed ? `${escapeHTML(info.mostMissed.activity.name)} · ${info.mostMissed.missed} missed` : 'Not enough data';
    const bestText = info.bestDay ? `${info.bestDay.name} · ${fmtRate(info.bestDay.rate)}` : 'Not enough data';
    const weakText = info.weakDay && info.weakDay !== info.bestDay ? `${info.weakDay.name} · ${fmtRate(info.weakDay.rate)}` : (info.weakDay ? `${info.weakDay.name} · ${fmtRate(info.weakDay.rate)}` : 'Not enough data');
    const streakRows = info.streaks.length ? info.streaks.map(row => `<div class="rank-row"><strong>${escapeHTML(row.activity.name)}${row.activity.archivedAt ? ' <span class="quiet-copy">(archived)</span>' : ''}</strong><span>Current ${row.current} days · Longest ${row.longest} days</span></div>`).join('') : '<p class="quiet-copy">Add an activity to start a streak.</p>';
    const { activityOptions, categories, targetOptions } = filterOptions();
    screenHost.innerHTML = `<section class="screen-heading"><div><p class="eyebrow">NOTICE YOUR SMALL WINS</p><h1>Insights</h1><p>${periodCopy(from, to)} · Numbers are based on scheduled days.</p></div></section><section class="stats-grid">${statMarkup('Completion rate', fmtRate(info.rate), change)}${statMarkup('Total completions', String(info.done), `${info.missed} missed · ${info.skipped} skipped`)}${statMarkup('Average per active day', info.average == null ? '—' : info.average.toFixed(1), info.average == null ? 'Not enough data yet' : `${info.activeDays} days with scheduled activity`)}${statMarkup('Scheduled check-ins', String(info.scheduled), info.pending ? `${info.pending} still open today` : 'Past days are closed')}</section><div class="insight-split"><section class="insight-panel"><h2>Activity patterns</h2><div class="rank-list"><div class="rank-row"><span>Most consistent</span><strong>${activityRate}</strong></div><div class="rank-row"><span>Most missed</span><strong>${missedText}</strong></div><div class="rank-row"><span>Best weekday</span><strong>${bestText}</strong></div><div class="rank-row"><span>Weakest weekday</span><strong>${weakText}</strong></div></div></section><section class="insight-panel suggestion-panel"><p class="eyebrow">A SMALL NEXT STEP</p><h2>Your nudge</h2><p>${escapeHTML(info.suggestion)}</p></section></div><section class="insight-panel" style="margin-top:12px"><h2>Streaks by activity</h2><div class="rank-list">${streakRows}</div></section><section class="filter-panel"><div class="filter-grid"><label>Time range<select data-filter="range"><option value="week" ${insightFilters.range === 'week' ? 'selected' : ''}>This week</option><option value="month" ${insightFilters.range === 'month' ? 'selected' : ''}>This month</option><option value="year" ${insightFilters.range === 'year' ? 'selected' : ''}>This year</option><option value="custom" ${insightFilters.range === 'custom' ? 'selected' : ''}>Custom dates</option></select></label><label>Activity<select data-filter="activityId"><option value="">All activities</option>${activityOptions}</select></label><label>Category<select data-filter="category"><option value="">All categories</option>${categories}</select></label><label>Graph<select data-filter="view"><option value="line" ${insightFilters.view === 'line' ? 'selected' : ''}>Daily trend</option><option value="week" ${insightFilters.view === 'week' ? 'selected' : ''}>By week</option><option value="month" ${insightFilters.view === 'month' ? 'selected' : ''}>By month</option><option value="weekday" ${insightFilters.view === 'weekday' ? 'selected' : ''}>By weekday</option><option value="category" ${insightFilters.view === 'category' ? 'selected' : ''}>By category</option><option value="activity" ${insightFilters.view === 'activity' ? 'selected' : ''}>By activity</option><option value="donut" ${insightFilters.view === 'donut' ? 'selected' : ''}>Done / missed / skipped</option><option value="heatmap" ${insightFilters.view === 'heatmap' ? 'selected' : ''}>Year heatmap</option><option value="target" ${insightFilters.view === 'target' ? 'selected' : ''}>Target progress</option></select></label><div class="date-range" ${insightFilters.range === 'custom' ? '' : 'hidden'}><label>From<input data-filter="from" type="date" value="${insightFilters.from || from}"></label><label>To<input data-filter="to" type="date" value="${insightFilters.to || to}"></label></div></div></section><section class="graph-card"><div id="graph-content"><div class="chart-empty">Loading your graph…</div></div></section>`;
    ensureChartLibrary().then(() => drawInsightGraph(from, to, filter)).catch(() => {
      $('#graph-content').innerHTML = '<div class="chart-empty">The chart library is unavailable. Reopen Insights while online once, then it will be ready offline.</div>';
    });
  }
  function ensureChartLibrary() {
    if (window.Chart) return Promise.resolve(window.Chart);
    if (chartLoadPromise) return chartLoadPromise;
    chartLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/chart.umd.min.js'; script.async = true;
      script.onload = () => window.Chart ? resolve(window.Chart) : reject(new Error('Chart did not load'));
      script.onerror = () => reject(new Error('Chart could not be loaded'));
      document.head.appendChild(script);
    });
    return chartLoadPromise;
  }
  function chartColors() {
    const style = getComputedStyle(document.body);
    return { ink: style.getPropertyValue('--ink').trim(), muted: style.getPropertyValue('--muted').trim(), line: style.getPropertyValue('--line').trim(), green: style.getPropertyValue('--green').trim(), yellow: style.getPropertyValue('--yellow').trim(), coral: style.getPropertyValue('--coral').trim() };
  }
  function graphEmpty(message) { if (chart) { chart.destroy(); chart = null; } $('#graph-content').innerHTML = `<div class="chart-empty">${escapeHTML(message)}</div>`; }
  function createChart(canvas, config) {
    if (chart) { chart.destroy(); chart = null; }
    const colors = chartColors();
    config.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { labels: { color: colors.ink, usePointStyle: true, boxWidth: 8 } }, tooltip: { enabled: true, backgroundColor: colors.ink, titleColor: '#fff', bodyColor: '#fff', padding: 10 } }, scales: config.type === 'doughnut' ? {} : { x: { ticks: { color: colors.muted, maxRotation: 0, autoSkip: true }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: colors.muted }, grid: { color: colors.line } } } }, config.options || {});
    chart = new Chart(canvas, config);
  }
  function graphScaffold(title, takeaway, selectorHTML = '') {
    $('#graph-content').innerHTML = `<div class="graph-heading"><div><p class="eyebrow">YOUR PATTERN</p><h2>${escapeHTML(title)}</h2></div>${selectorHTML}</div><div class="chart-wrap"><canvas id="insight-chart" role="img" aria-label="${escapeHTML(title)}"></canvas></div><p class="chart-takeaway">${escapeHTML(takeaway)}</p>`;
  }
  function appendDataTable(headers, rows) {
    const table = `<details class="chart-data"><summary>View graph values as a table</summary><table><thead><tr>${headers.map(header => `<th scope="col">${escapeHTML(header)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(value => `<td>${escapeHTML(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
    $('#graph-content').insertAdjacentHTML('beforeend', table);
  }
  function drawInsightGraph(from, to, filter) {
    if (activeScreen !== 'insights') return;
    const rows = Calc.makeRows(from, to, Store.data, today, filter);
    const selected = insightFilters.view;
    const colors = chartColors();
    if (selected === 'heatmap') { drawHeatmap(from, filter); return; }
    if (selected === 'donut') {
      const totals = Calc.period(from, to, Store.data, today, filter);
      if (!totals.done && !totals.missed && !totals.skipped) return graphEmpty('Not enough data to compare done, missed, and skipped yet.');
      const values = [totals.done, totals.missed, totals.skipped];
      const labels = ['Done', 'Missed', 'Skipped'];
      const max = Math.max(...values); const major = labels[values.indexOf(max)];
      graphScaffold('Done, missed and skipped', `${major} has the most check-ins in this range. Tap a slice to see its count.`);
      createChart($('#insight-chart'), { type: 'doughnut', data: { labels, datasets: [{ data: values, backgroundColor: [colors.green, colors.coral, colors.yellow], borderColor: colors.line, borderWidth: 2, hoverOffset: 5 }] }, options: { cutout: '62%', plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: context => `${context.label}: ${context.raw}` } } } } });
      appendDataTable(['Status', 'Check-ins'], labels.map((label, index) => [label, values[index]]));
      return;
    }
    if (selected === 'target') { drawTarget(from, to, filter); return; }
    if (!rows.some(row => row.items.some(item => ['done', 'missed', 'pending'].includes(item.status)))) return graphEmpty('Not enough scheduled check-ins in this range to draw a graph.');
    if (selected === 'line') {
      const allDays = rows.map(row => {
        const done = row.items.filter(item => item.status === 'done').length;
        const eligible = row.items.filter(item => ['done', 'missed', 'pending'].includes(item.status)).length;
        return { date: row.date, rate: eligible ? done / eligible * 100 : null };
      });
      const average = allDays.map((item, index) => {
        const window = allDays.slice(Math.max(0, index - 6), index + 1).map(day => day.rate).filter(rate => rate != null);
        return window.length ? window.reduce((a, b) => a + b, 0) / window.length : null;
      });
      if (!allDays.some(day => day.rate != null)) return graphEmpty('Not enough data for a daily completion trend yet.');
      const valid = allDays.map(day => day.rate).filter(value => value != null);
      const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
      const first = valid[0], last = valid[valid.length - 1];
      const takeaway = valid.length > 1 ? `Daily completion averaged ${Math.round(avg)}%; the latest day is ${last >= first ? 'holding steady or improving' : 'a little quieter'} compared with the first.` : `Your daily completion is ${Math.round(avg)}% so far. More days will reveal a trend.`;
      graphScaffold('Daily completion · with 7-day average', takeaway);
      createChart($('#insight-chart'), { type: 'line', data: { labels: allDays.map(day => shortDate(day.date)), datasets: [{ label: 'Daily completion', data: allDays.map(day => day.rate), borderColor: colors.green, backgroundColor: colors.green, pointRadius: 2, pointHoverRadius: 5, tension: .28, spanGaps: false }, { label: '7-day average', data: average, borderColor: colors.yellow, backgroundColor: colors.yellow, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 4, tension: .28, spanGaps: true }] }, options: { scales: { x: { ticks: { color: colors.muted, maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false } }, y: { min: 0, max: 100, ticks: { color: colors.muted, callback: value => `${value}%` }, grid: { color: colors.line } } }, plugins: { tooltip: { callbacks: { label: context => `${context.dataset.label}: ${context.raw == null ? 'No scheduled activity' : `${Math.round(context.raw)}%`}` } } } } });
      appendDataTable(['Date', 'Daily completion', '7-day average'], allDays.map((day, index) => [dateLabel(day.date, { month: 'short', day: 'numeric', year: 'numeric' }), day.rate == null ? 'No scheduled activity' : `${Math.round(day.rate)}%`, average[index] == null ? '—' : `${Math.round(average[index])}%`]));
      return;
    }
    const bars = Calc.groupBars(rows, selected);
    if (!bars.length) return graphEmpty('Not enough data for this breakdown yet.');
    const titleMap = { week: 'Completion by week', month: 'Completion by month', weekday: 'Completion by weekday', category: 'Completion by category', activity: 'Completion by activity' };
    const best = bars.filter(item => item.rate != null).slice().sort((a, b) => b.rate - a.rate)[0];
    const lowest = bars.filter(item => item.rate != null).slice().sort((a, b) => a.rate - b.rate)[0];
    const takeaway = best && lowest ? `${best.label} is highest at ${Math.round(best.rate)}%; ${lowest.label} is lowest at ${Math.round(lowest.rate)}%.` : 'More completed days will make this comparison useful.';
    const labels = bars.map(item => selected === 'week' ? shortDate(item.label) : item.label);
    graphScaffold(titleMap[selected], takeaway);
    createChart($('#insight-chart'), { type: 'bar', data: { labels, datasets: [{ label: 'Completion rate', data: bars.map(item => item.rate), backgroundColor: bars.map((item, index) => index % 2 ? colors.yellow : colors.green), borderRadius: 6, maxBarThickness: 42 }] }, options: { scales: { x: { ticks: { color: colors.muted, maxRotation: 0, autoSkip: true }, grid: { display: false } }, y: { min: 0, max: 100, ticks: { color: colors.muted, callback: value => `${value}%` }, grid: { color: colors.line } } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => { const item = bars[context.dataIndex]; return `${Math.round(item.rate || 0)}% · ${item.done}/${item.total} check-ins`; } } } } } });
    appendDataTable(['Group', 'Completion rate', 'Done / eligible'], bars.map(item => [item.label, item.rate == null ? 'Not enough data' : `${Math.round(item.rate)}%`, `${item.done} / ${item.total}`]));
  }
  function drawHeatmap(from, filter) {
    const year = Number(from.slice(0, 4));
    const yearFrom = `${year}-01-01`, yearTo = `${year}-12-31`;
    const rows = Calc.makeRows(yearFrom, yearTo, Store.data, today, filter);
    const rowMap = new Map(rows.map(row => [row.date, row]));
    const date = Store.fromISO(yearFrom);
    const cells = [];
    for (let index = 0; index < 366; index++) {
      if (date.getFullYear() !== year) break;
      const key = Store.localDate(date);
      const row = rowMap.get(key);
      const eligible = row ? row.items.filter(item => ['done', 'missed', 'pending'].includes(item.status)).length : 0;
      const done = row ? row.items.filter(item => item.status === 'done').length : 0;
      const rate = eligible ? done / eligible : null;
      const level = rate == null ? 0 : rate === 0 ? 1 : rate < .5 ? 2 : rate < 1 ? 3 : 4;
      const title = `${dateLabel(key, { weekday: 'short', month: 'short', day: 'numeric' })}: ${rate == null ? 'no scheduled check-ins' : `${done} of ${eligible} done (${Math.round(rate * 100)}%)`}`;
      cells.push(`<button class="heat-cell ${rate == null ? 'no-data' : ''}" data-level="${level}" title="${escapeHTML(title)}" aria-label="${escapeHTML(title)}" data-action="heat-day" data-date="${key}"></button>`);
      date.setDate(date.getDate() + 1);
    }
    graphEmpty('');
    $('#graph-content').innerHTML = `<div class="graph-heading"><div><p class="eyebrow">THE FULL PICTURE</p><h2>${year} activity heatmap</h2></div></div><div class="heatmap-wrap"><div class="heat-months">${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map(month => `<span>${month}</span>`).join('')}</div><div class="heatmap">${cells.join('')}</div><div class="heat-legend"><span>Less</span><i class="heat-cell no-data"></i><i class="heat-cell" data-level="1"></i><i class="heat-cell" data-level="2"></i><i class="heat-cell" data-level="3"></i><i class="heat-cell" data-level="4"></i><span>More</span></div></div><p class="chart-takeaway">Each square is one day. Darker squares mean a higher completion rate; empty squares had no eligible activities.</p>`;
  }
  function drawTarget(from, to, filter) {
    let activity = Store.getActivity(insightFilters.targetId);
    if (!activity && insightFilters.activityId) activity = Store.getActivity(insightFilters.activityId);
    if (!activity) return graphEmpty('Add an activity with a target to compare planned and actual amounts.');
    const target = activity.target || Object.values(Store.data.days).map(day => day[activity.id]).find(entry => entry && entry.target)?.target;
    if (!target) return graphEmpty('This activity has no measurable target. Choose a target activity or add one in Activities.');
    const selector = `<label class="sr-only" for="target-select">Target activity</label><select id="target-select" data-filter="targetId" aria-label="Target activity">${Store.data.activities.filter(item => item.target || Object.values(Store.data.days).some(day => day[item.id] && day[item.id].target)).map(item => `<option value="${escapeHTML(item.id)}" ${item.id === activity.id ? 'selected' : ''}>${escapeHTML(item.name)}</option>`).join('')}</select>`;
    const rows = Calc.makeRows(from, to, Store.data, today, { activityId: activity.id, category: filter.category });
    const values = Calc.targetRows(rows, activity);
    if (!values.length) return graphEmpty('No target check-ins are scheduled in this range.');
    const sumPlanned = values.reduce((sum, item) => sum + item.planned, 0);
    const sumActual = values.reduce((sum, item) => sum + item.actual, 0);
    const takeaway = `${fmtAmount(sumActual, target.unit)} completed out of ${fmtAmount(sumPlanned, target.unit)} planned in this range.`;
    graphScaffold(`Actual vs planned · ${activity.name}`, takeaway, selector);
    const colors = chartColors();
    createChart($('#insight-chart'), { type: 'bar', data: { labels: values.map(item => shortDate(item.date)), datasets: [{ label: `Actual (${target.unit || 'amount'})`, data: values.map(item => item.actual), backgroundColor: colors.green, borderRadius: 5 }, { label: `Planned (${target.unit || 'amount'})`, data: values.map(item => item.planned), backgroundColor: colors.yellow, borderRadius: 5 }] }, options: { scales: { x: { ticks: { color: colors.muted, maxTicksLimit: 9, maxRotation: 0, autoSkip: true }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: colors.muted }, grid: { color: colors.line } } }, plugins: { tooltip: { callbacks: { label: context => `${context.dataset.label}: ${context.raw} ${target.unit || ''}`.trim() } } } } });
    appendDataTable(['Date', `Actual (${target.unit || 'amount'})`, `Planned (${target.unit || 'amount'})`], values.map(item => [dateLabel(item.date, { month: 'short', day: 'numeric', year: 'numeric' }), item.actual, item.planned]));
  }
  function openActivityDialog(activity = null) {
    activityForm.reset();
    const formData = activityForm.elements;
    formData.id.value = activity ? activity.id : '';
    formData.name.value = activity ? activity.name : '';
    formData.category.value = activity ? activity.category : '';
    formData.hasTarget.checked = Boolean(activity && activity.target);
    formData.targetAmount.value = activity && activity.target ? activity.target.amount : '';
    formData.targetUnit.value = activity && activity.target ? activity.target.unit : '';
    $('#activity-dialog-title').textContent = activity ? 'Edit activity' : 'New activity';
    $('#target-fields').hidden = !formData.hasTarget.checked;
    const picker = $('#weekday-picker');
    picker.innerHTML = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => {
      const weekday = (index + 1) % 7;
      const checked = activity ? activity.weekdays.includes(weekday) : true;
      const name = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][index];
      return `<label class="weekday-option"><input type="checkbox" name="weekdays" value="${weekday}" ${checked ? 'checked' : ''} aria-label="${name}"><span aria-hidden="true">${label}</span></label>`;
    }).join('');
    activityDialog.showModal();
    formData.name.focus();
  }
  function openSkipDialog(id, date = today) {
    const activity = Store.getActivity(id);
    if (!activity) return;
    const form = $('#skip-form');
    form.elements.activityId.value = id;
    form.dataset.date = date;
    form.elements.reason.value = '';
    skipDialog.showModal();
    form.elements.reason.focus();
  }
  function changeEntry(id, date, status, extras = {}) {
    const activity = Store.getActivity(id);
    if (!activity) return;
    if (!Store.writeEntry(date, activity, Object.assign({ status }, extras))) { notify('Could not save. Check your device storage space.'); return; }
    render();
    notify(status === 'done' ? 'Nice work. One small tick added.' : status === 'skipped' ? 'Skipped for today. Thanks for the note.' : 'Your check-in was updated.');
  }
  function setScreen(name) {
    activeScreen = ['today', 'activities', 'history', 'insights'].includes(name) ? name : 'today';
    $$('.bottom-nav button').forEach(button => {
      if (button.dataset.screen === activeScreen) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (activeScreen === 'insights') ensureChartLibrary().catch(() => {});
    render();
  }
  function render() {
    if (activeScreen === 'today') renderToday();
    else if (activeScreen === 'activities') renderActivities();
    else if (activeScreen === 'history') renderHistory();
    else renderInsights();
  }
  function refreshDate() {
    const current = Store.localDate();
    if (current === today) return;
    today = current;
    $('#today-label').textContent = dateLabel(today, { weekday: 'short', month: 'short', day: 'numeric' });
    render();
  }
  function previousMonth(amount) {
    const [year, month] = historyMonth.split('-').map(Number);
    const date = new Date(year, month - 1 + amount, 1, 12);
    historyMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const maxDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    const day = Math.min(Number(historySelected.slice(-2)), maxDay);
    historySelected = `${historyMonth}-${String(day).padStart(2, '0')}`;
  }
  function exportBackup() {
    const backup = { format: 'ticktrack-backup', version: 1, exportedAt: new Date().toISOString(), data: Store.data };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `ticktrack-backup-${today}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    notify('Backup exported to this device.');
  }
  function importBackup(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { notify('That backup is larger than 5 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const backup = JSON.parse(reader.result);
        if (!backup || backup.format !== 'ticktrack-backup' || backup.version !== 1 || !Store.validData(backup.data)) { notify('This file is not a valid TickTrack backup.'); return; }
        if (!window.confirm('Import this backup and replace the activities and history currently saved on this device?')) return;
        if (!Store.importData(backup.data)) { notify('Could not save this backup on your device.'); return; }
        notify('Backup restored.'); render();
      } catch (error) { notify('Could not read that backup file.'); }
    };
    reader.onerror = () => notify('Could not read that backup file.');
    reader.readAsText(file);
  }

  $('#today-label').textContent = dateLabel(today, { weekday: 'short', month: 'short', day: 'numeric' });
  $('.brand').addEventListener('click', event => { event.preventDefault(); setScreen('today'); });
  document.body.dataset.theme = Store.data.theme || 'light';
  $('#theme-toggle').setAttribute('aria-label', Store.data.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  $('#theme-toggle').addEventListener('click', () => setTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark'));
  $$('.bottom-nav button').forEach(button => button.addEventListener('click', () => setScreen(button.dataset.screen)));
  $$('.close-dialog').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
  activityForm.elements.hasTarget.addEventListener('change', event => { $('#target-fields').hidden = !event.target.checked; });
  activityForm.addEventListener('submit', event => {
    event.preventDefault();
    const values = activityForm.elements;
    const weekdays = $$('input[name="weekdays"]:checked', activityForm).map(input => Number(input.value));
    if (!weekdays.length) { notify('Choose at least one weekday.'); return; }
    const target = values.hasTarget.checked ? { amount: Number(values.targetAmount.value), unit: values.targetUnit.value.trim() } : null;
    if (target && (!Number.isFinite(target.amount) || target.amount <= 0 || !target.unit)) { notify('Add a target amount and unit, or turn the target off.'); return; }
    const fields = { name: values.name.value.trim(), category: values.category.value.trim() || 'Other', weekdays, target };
    if (!fields.name) { notify('Give your activity a name first.'); return; }
    const id = values.id.value;
    if (id) Store.updateActivity(id, fields, today); else Store.addActivity(fields, today);
    activityDialog.close(); render(); notify(id ? 'Activity updated. Past check-ins are unchanged.' : 'Activity added.');
  });
  $('#skip-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    const reason = form.elements.reason.value.trim();
    if (!reason) { notify('Add a short reason to save this skip.'); return; }
    const id = form.elements.activityId.value;
    const date = form.dataset.date || today;
    skipDialog.close();
    changeEntry(id, date, 'skipped', { reason, amount: undefined });
  });
  screenHost.addEventListener('click', event => {
    const control = event.target.closest('[data-action]');
    if (!control) return;
    const action = control.dataset.action;
    const id = control.dataset.id;
    const date = control.dataset.date || today;
    if (action === 'go-activities') setScreen('activities');
    else if (action === 'new-activity') openActivityDialog();
    else if (action === 'edit-activity') openActivityDialog(Store.getActivity(id));
    else if (action === 'archive-activity') {
      const activity = Store.getActivity(id);
      if (activity && window.confirm(`Archive “${activity.name}”? Its past check-ins will stay in History.`)) { Store.archiveActivity(id, today); render(); notify('Activity archived. Past check-ins are unchanged.'); }
    } else if (action === 'done') changeEntry(id, date, 'done');
    else if (action === 'undo') changeEntry(id, date, 'pending', { amount: undefined, reason: undefined });
    else if (action === 'history-done') changeEntry(id, date, 'done');
    else if (action === 'history-unskip') changeEntry(id, date, date < today ? 'missed' : 'pending', { reason: undefined });
    else if (action === 'skip') openSkipDialog(id, date);
    else if (action === 'focus-amount') { const input = $(`#amount-${CSS.escape(id)}`); if (input) input.focus(); }
    else if (action === 'amount-done') {
      const activity = Store.getActivity(id); const input = $(`#amount-${CSS.escape(id)}`); const value = Number(input.value);
      if (!input.value || !Number.isFinite(value) || value < 0) { notify('Enter the amount you completed.'); input.focus(); return; }
      changeEntry(id, date, 'done', { amount: value, reason: undefined });
    } else if (action === 'select-day') { historySelected = control.dataset.date; renderHistory(); }
    else if (action === 'month-prev') { previousMonth(-1); renderHistory(); }
    else if (action === 'month-next') {
      const [year, month] = historyMonth.split('-').map(Number); const next = new Date(year, month, 1, 12); const monthString = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
      const latestAllowed = today.slice(0, 7) > '2027-01' ? today.slice(0, 7) : '2027-01';
      if (monthString > latestAllowed) return;
      historyMonth = monthString; const day = Math.min(Number(historySelected.slice(-2)), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()); historySelected = `${historyMonth}-${String(day).padStart(2, '0')}`; renderHistory();
    } else if (action === 'export') exportBackup();
    else if (action === 'import') $('#import-file').click();
    else if (action === 'heat-day') { historySelected = control.dataset.date; historyMonth = historySelected.slice(0, 7); setScreen('history'); }
  });
  screenHost.addEventListener('change', event => {
    const field = event.target.closest('[data-filter]');
    if (!field) return;
    insightFilters[field.dataset.filter] = field.value;
    if (field.dataset.filter === 'range' && field.value === 'custom') { if (!insightFilters.from) insightFilters.from = today; if (!insightFilters.to) insightFilters.to = today; }
    renderInsights();
  });
  screenHost.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('.amount-entry input')) {
      event.preventDefault(); event.target.closest('.amount-entry').querySelector('[data-action="amount-done"]').click();
    }
  });
  $('#import-file').addEventListener('change', event => { importBackup(event.target.files[0]); event.target.value = ''; });
  window.addEventListener('focus', refreshDate);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDate(); });
  setInterval(refreshDate, 60000);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  render();
  if (Store.loadError) notify(Store.loadError);
})();
