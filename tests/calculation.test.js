'use strict';
const assert = require('node:assert/strict');
const memory = new Map();
global.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, value)
};
global.window = global;
require('../js/storage.js');
require('../js/calculations.js');
const Store = global.TickTrackStorage;
const Calc = global.TickTrackCalculations;

function fixture() {
  return {
    version: 1, startDate: '2027-01-01', createdAt: '2026-12-20T00:00:00.000Z', theme: 'light',
    activities: [
      { id: 'daily', name: 'Daily reading', category: 'Mind', weekdays: [0, 1, 2, 3, 4, 5, 6], target: { amount: 20, unit: 'pages' }, createdOn: '2027-01-01', archivedAt: null },
      { id: 'archive', name: 'Seasonal walk', category: 'Health', weekdays: [1, 3, 5], target: null, createdOn: '2027-01-01', archivedAt: '2027-07-01' },
      { id: 'chain', name: 'Stretch', category: 'Health', weekdays: [0, 1, 2, 3, 4, 5, 6], target: null, createdOn: '2027-01-01', archivedAt: null }
    ],
    days: {}
  };
}
function setStatus(data, date, id, status, extra = {}) {
  data.days[date] = data.days[date] || {};
  const activity = data.activities.find(item => item.id === id);
  data.days[date][id] = Object.assign({ scheduled: true, status, name: activity.name, category: activity.category, target: activity.target }, extra);
}

const data = fixture();
assert.equal(Store.importData(data), true, 'independent fixture imports');
Store.materializeThrough('2027-12-31');
setStatus(Store.data, '2027-01-01', 'daily', 'done', { amount: 18 });
setStatus(Store.data, '2027-01-02', 'daily', 'skipped', { reason: 'Travel day' });
setStatus(Store.data, '2027-01-03', 'daily', 'missed');
setStatus(Store.data, '2027-12-31', 'daily', 'done', { amount: 20 });
setStatus(Store.data, '2027-12-29', 'chain', 'done');
setStatus(Store.data, '2027-12-30', 'chain', 'skipped', { reason: 'Rest day' });
setStatus(Store.data, '2027-12-31', 'chain', 'done');

const year = Calc.period('2027-01-01', '2027-12-31', Store.data, '2028-01-01');
const activitySchedules = Store.data.activities.reduce((sum, activity) => {
  let count = 0;
  for (let date = '2027-01-01'; date <= '2027-12-31'; date = Store.addDays(date, 1)) if (Store.scheduled(activity, date)) count++;
  return sum + count;
}, 0);
assert.equal(year.scheduled, activitySchedules - 2, 'skipped entries are excluded from completion denominator');
assert.equal(year.done, 4, 'year summary totals completions across a full year');
assert.equal(year.skipped, 2, 'year summary keeps skipped entries distinct');
assert.equal(year.rate, year.done / year.scheduled * 100, 'completion rate is done divided by non-skipped scheduled entries');
const targetData = Calc.targetRows(Calc.makeRows('2027-01-01', '2027-01-03', Store.data, '2028-01-01', { activityId: 'daily' }), Store.data.activities.find(activity => activity.id === 'daily'));
assert.deepEqual(targetData.find(item => item.date === '2027-01-01'), { date: '2027-01-01', planned: 20, actual: 18, unit: 'pages' }, 'target chart uses the saved actual amount against the day snapshot target');
assert.equal(targetData.some(item => item.date === '2027-01-02'), false, 'skipped days are omitted from target comparisons');

const january = Calc.period('2027-01-01', '2027-01-31', Store.data, '2028-01-01');
const february = Calc.period('2027-02-01', '2027-02-28', Store.data, '2028-01-01');
assert.ok(january.scheduled > 0 && february.scheduled > 0, 'month boundary ranges have their own scheduled counts');
assert.equal(Calc.statusFor('2027-01-31', Store.data.activities[0], Store.data, '2028-01-01'), 'missed', 'unsaved scheduled past day becomes missed');
assert.equal(Calc.statusFor('2027-01-02', Store.data.activities[0], Store.data, '2028-01-01'), 'skipped', 'skip survives month and year summaries');

const boundary = Calc.period('2027-12-31', '2028-01-01', Store.data, '2028-01-01');
assert.equal(boundary.done, 2, 'Dec 31 completions survive the New Year boundary');
assert.equal(boundary.pending, 2, 'current-day activities remain pending instead of being marked missed');
assert.equal(boundary.missed, 0, 'today is not counted as missed');
const comparison = Calc.comparePeriods('2028-01-01', '2028-12-31', Store.data, '2028-01-01');
assert.equal(comparison.previous.rows.length, 1, 'a partial current period compares against the same elapsed span of the prior period');
assert.equal(comparison.previous.rows[0].date, '2027-12-31', 'the previous-period comparison ends on the matching prior date');
const chain = Calc.activityStats('2027-12-01', '2028-01-01', Store.data, '2028-01-01').find(item => item.activity.id === 'chain');
assert.equal(chain.current, 2, 'a skipped scheduled day does not break a current streak');

const archived = Store.data.activities.find(activity => activity.id === 'archive');
assert.ok(Store.data.days['2027-06-30'] && Store.data.days['2027-06-30'].archive, 'archive activity has its last scheduled records snapshotted');
assert.equal(Store.getEntry('2027-07-01', archived), null, 'archived activity is not scheduled after its archive boundary');
assert.equal(Store.data.days['2027-01-04'].archive.name, 'Seasonal walk', 'archived history keeps the original activity name');

const editedData = fixture();
Store.importData(editedData);
Store.materializeThrough('2027-01-31');
Store.updateActivity('daily', { name: 'New title', category: 'Learning', weekdays: [0], target: { amount: 10, unit: 'minutes' } }, '2027-01-31');
assert.equal(Store.data.days['2027-01-02'].daily.name, 'Daily reading', 'editing preserves old day names');
assert.equal(Store.data.days['2027-01-02'].daily.category, 'Mind', 'editing preserves old categories');
assert.equal(Store.data.days['2027-01-02'].daily.target.amount, 20, 'editing preserves old targets');
assert.equal(Store.getEntry('2027-01-03', Store.getActivity('daily')).name, 'Daily reading', 'today snapshot keeps the pre-edit schedule');
const malformed = JSON.parse(JSON.stringify(Store.data));
malformed.days['2027-01-02'].daily.status = 'skipped';
malformed.days['2027-01-02'].daily.reason = '';
assert.equal(Store.validData(malformed), false, 'backup validation rejects a skipped record with no reason');
assert.equal(memory.has(Store.KEY), true, 'test data is kept in the isolated localStorage mock');
Store.importData(fixture());
Store.archiveActivity('daily', '2026-12-30');
assert.equal(Store.getActivity('daily').archivedAt, '2027-01-01', 'archiving a not-yet-started sample activity keeps its date bounds valid');
assert.equal(Store.validData(Store.data), true, 'pre-start archive remains a valid backup');

console.log('TickTrack calculation checks passed: full year, month/year boundaries, skipped day, streak, archive, and edit snapshots.');
