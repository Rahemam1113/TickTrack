(function (root) {
  'use strict';
  const KEY = 'ticktrack-data-v1';
  const START_DATE = '2027-01-01';

  function localDate(date) {
    const value = date || new Date();
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  function fromISO(iso) { return new Date(`${iso}T12:00:00`); }
  function addDays(iso, amount) {
    const date = fromISO(iso);
    date.setDate(date.getDate() + amount);
    return localDate(date);
  }
  function weekdaysFor(names) { return names.map(name => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name)); }
  function sampleData() {
    const createdOn = START_DATE;
    return {
      version: 1,
      startDate: START_DATE,
      createdAt: new Date().toISOString(),
      theme: 'light',
      activities: [
        { id: 'sample-read', name: 'Read a few pages', category: 'Mind', weekdays: weekdaysFor(['Mon', 'Wed', 'Fri']), target: { amount: 20, unit: 'pages' }, createdOn, archivedAt: null },
        { id: 'sample-walk', name: 'Go for a walk', category: 'Health', weekdays: weekdaysFor(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']), target: { amount: 30, unit: 'minutes' }, createdOn, archivedAt: null },
        { id: 'sample-journal', name: 'Write a quick note', category: 'Mind', weekdays: [0, 1, 2, 3, 4, 5, 6], target: null, createdOn, archivedAt: null }
      ],
      days: {}
    };
  }
  function validISO(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && localDate(fromISO(value)) === value;
  }
  function validTarget(target) {
    return target === null || (target && Number.isFinite(target.amount) && target.amount > 0 && target.amount <= 1000000 && typeof target.unit === 'string' && target.unit.length > 0 && target.unit.length <= 20);
  }
  let loadError = null;
  function validData(data) {
    if (!data || data.version !== 1 || data.startDate !== START_DATE || !Array.isArray(data.activities) || typeof data.days !== 'object' || !data.days) return false;
    if (data.activities.length > 500 || Object.keys(data.days).length > 5000) return false;
    const ids = new Set();
    for (const activity of data.activities) {
      if (!activity || typeof activity.id !== 'string' || !activity.id || ids.has(activity.id)) return false;
      ids.add(activity.id);
      if (typeof activity.name !== 'string' || !activity.name.trim() || activity.name.length > 60) return false;
      if (typeof activity.category !== 'string' || activity.category.length > 32) return false;
      if (!Array.isArray(activity.weekdays) || !activity.weekdays.length || new Set(activity.weekdays).size !== activity.weekdays.length || activity.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) return false;
      if (!validISO(activity.createdOn) || activity.createdOn < START_DATE || activity.createdOn > '2100-12-31') return false;
      if (activity.archivedAt !== null && (!validISO(activity.archivedAt) || activity.archivedAt < activity.createdOn || activity.archivedAt > '2100-12-31')) return false;
      if (!validTarget(activity.target)) return false;
    }
    for (const [date, entries] of Object.entries(data.days)) {
      if (!validISO(date) || date < START_DATE || date > '2100-12-31' || !entries || typeof entries !== 'object' || Array.isArray(entries)) return false;
      for (const [id, entry] of Object.entries(entries)) {
        if (!ids.has(id) || !entry || entry.scheduled !== true || !['done', 'skipped', 'missed', 'pending'].includes(entry.status)) return false;
        if (entry.status === 'skipped' && (typeof entry.reason !== 'string' || !entry.reason.trim() || entry.reason.length > 180)) return false;
        if (entry.amount !== undefined && (!Number.isFinite(entry.amount) || entry.amount < 0 || entry.amount > 1000000)) return false;
        if (entry.reason !== undefined && (typeof entry.reason !== 'string' || entry.reason.length > 180)) return false;
        if (entry.name !== undefined && (typeof entry.name !== 'string' || entry.name.length > 60)) return false;
        if (entry.category !== undefined && (typeof entry.category !== 'string' || entry.category.length > 32)) return false;
        if (entry.target !== undefined && !validTarget(entry.target)) return false;
      }
    }
    return true;
  }
  function read() {
    let rawValue = null;
    try {
      rawValue = localStorage.getItem(KEY);
      if (!rawValue) return sampleData();
      const data = JSON.parse(rawValue);
      if (validData(data)) return data;
      loadError = 'Saved data was not valid. A fresh set of sample activities is open; a recovery copy was kept in this browser.';
      try { localStorage.setItem(`${KEY}-recovery`, rawValue); } catch (error) { /* Preserve the original key if recovery storage is full. */ }
      return sampleData();
    } catch (error) {
      loadError = 'Saved data could not be read. A fresh set of sample activities is open.';
      if (rawValue) {
        try { localStorage.setItem(`${KEY}-recovery`, rawValue); loadError += ' A recovery copy was kept in this browser.'; } catch (recoveryError) { /* Leave the original value untouched. */ }
      }
      return sampleData();
    }
  }
  let data = read();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); loadError = null; return true; }
    catch (error) { return false; }
  }
  function activeOn(activity, date) {
    return date >= activity.createdOn && (!activity.archivedAt || date < activity.archivedAt);
  }
  function scheduled(activity, date) {
    return activeOn(activity, date) && activity.weekdays.includes(fromISO(date).getDay());
  }
  function snapshot(activity) {
    return {
      scheduled: true, status: 'pending', name: activity.name, category: activity.category,
      target: activity.target ? { amount: activity.target.amount, unit: activity.target.unit } : null
    };
  }
  function materializeThrough(date) {
    for (const activity of data.activities) {
      let cursor = activity.createdOn < data.startDate ? data.startDate : activity.createdOn;
      while (cursor <= date) {
        if (scheduled(activity, cursor)) {
          data.days[cursor] = data.days[cursor] || {};
          if (!data.days[cursor][activity.id]) data.days[cursor][activity.id] = snapshot(activity);
        }
        cursor = addDays(cursor, 1);
      }
    }
  }
  function getActivity(id) { return data.activities.find(activity => activity.id === id) || null; }
  function getEntry(date, activity) {
    const saved = data.days[date] && data.days[date][activity.id];
    if (saved) return saved;
    if (!scheduled(activity, date) || date < data.startDate) return null;
    return snapshot(activity);
  }
  function due(date) {
    if (date < data.startDate) return [];
    return data.activities.filter(activity => scheduled(activity, date)).map(activity => ({ activity, entry: getEntry(date, activity) }));
  }
  function writeEntry(date, activity, changes) {
    if (!activity || !getEntry(date, activity)) return false;
    data.days[date] = data.days[date] || {};
    const previous = data.days[date][activity.id] || snapshot(activity);
    data.days[date][activity.id] = Object.assign({}, previous, changes, { scheduled: true, updatedAt: new Date().toISOString() });
    return save();
  }
  function addActivity(fields, date) {
    const activity = {
      id: `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name: fields.name.trim(), category: fields.category.trim() || 'Other',
      weekdays: [...new Set(fields.weekdays)].sort(), target: fields.target || null,
      createdOn: date, archivedAt: null
    };
    data.activities.push(activity); save(); return activity;
  }
  function updateActivity(id, fields, date) {
    const activity = getActivity(id);
    if (!activity) return false;
    materializeThrough(date);
    activity.name = fields.name.trim();
    activity.category = fields.category.trim() || 'Other';
    activity.weekdays = [...new Set(fields.weekdays)].sort();
    activity.target = fields.target || null;
    save(); return true;
  }
  function archiveActivity(id, date) {
    const activity = getActivity(id);
    if (!activity || activity.archivedAt) return false;
    materializeThrough(date);
    activity.archivedAt = activity.createdOn > date ? activity.createdOn : addDays(date, 1);
    save(); return true;
  }
  function importData(next) {
    if (!validData(next)) return false;
    data = JSON.parse(JSON.stringify(next));
    const saved = save();
    if (saved) loadError = null;
    return saved;
  }
  function setTheme(theme) { data.theme = theme === 'dark' ? 'dark' : 'light'; save(); }
  function activeActivities() { return data.activities.filter(activity => !activity.archivedAt); }

  root.TickTrackStorage = {
    KEY, START_DATE, localDate, fromISO, addDays, sampleData, validData,
    get data() { return data; }, get loadError() { return loadError; },
    save, getActivity, getEntry, due, scheduled, materializeThrough, addActivity, updateActivity, archiveActivity,
    importData, setTheme, activeActivities
  };
  if (!loadError) save();
})(window);
