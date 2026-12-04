(function (root, factory) {
  'use strict';
  var engine = factory();
  if (typeof module === 'object' && module.exports) module.exports = engine;
  if (root) root.PaulenEngine = engine;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var TOTAL = 365;
  var START_DATE = '2026-11-17';
  var DAY_MS = 86400000;
  var startDay = Date.UTC(2026, 10, 17);
  var madridFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
  });

  function todayKey(date) {
    var value = date === undefined ? new Date() : new Date(date);
    if (Number.isNaN(value.getTime())) throw new RangeError('Fecha no válida.');
    var parts = madridFormatter.formatToParts(value);
    function part(type) { return parts.find(function (item) { return item.type === type; }).value; }
    return part('year') + '-' + part('month') + '-' + part('day');
  }

  function numberId(value) {
    var id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    return Number.isSafeInteger(id) && id >= 1 ? id : null;
  }

  function validId(value, catalog) {
    var id = numberId(value);
    return id !== null && (catalog ? catalog.has(id) : id <= TOTAL) ? id : null;
  }

  function validDateKey(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parsed = new Date(value + 'T12:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function createState() {
    return {
      version: 1,
      mode: 'demo',
      opened: {},
      favorites: [],
      reminder: { enabled: false, time: '10:00' }
    };
  }

  function sanitizeState(raw, catalog) {
    var state = createState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state;
    function storedId(value) {
      var id = numberId(value);
      // Keep imported progress when a file temporarily leaves the catalog.
      return id !== null && (id <= TOTAL || (catalog && id >= 1000)) ? id : null;
    }
    state.mode = raw.mode === 'daily' ? 'daily' : 'demo';
    if (raw.opened && typeof raw.opened === 'object' && !Array.isArray(raw.opened)) {
      Object.keys(raw.opened).forEach(function (key) {
        var id = storedId(key);
        if (id !== null && validDateKey(raw.opened[key])) state.opened[id] = raw.opened[key];
      });
    }
    if (Array.isArray(raw.favorites)) {
      state.favorites = Array.from(new Set(raw.favorites.map(storedId).filter(function (id) { return id !== null; })));
    }
    if (raw.reminder && typeof raw.reminder === 'object') {
      state.reminder.enabled = raw.reminder.enabled === true;
      if (typeof raw.reminder.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(raw.reminder.time)) {
        state.reminder.time = raw.reminder.time;
      }
    }
    return state;
  }

  // The birthday is day 1. Outside this gift's year return 0 / 366.
  function dayIndex(date) {
    var day = new Date(todayKey(date) + 'T00:00:00Z').getTime();
    return Math.max(0, Math.min(TOTAL + 1, Math.floor((day - startDay) / DAY_MS) + 1));
  }

  function blockedReason(state, id, date) {
    if (id === null) return 'invalid-id';
    if (Object.prototype.hasOwnProperty.call(state.opened, id)) return null;
    if (state.mode === 'demo') return null;
    var index = dayIndex(date);
    if (index === 0) return 'not-started';
    if (index > TOTAL) return 'year-complete';
    var today = todayKey(date);
    // Demo openings also count if daily mode is enabled on the same date.
    if (Object.values(state.opened).includes(today)) return 'daily-limit';
    return null;
  }

  function canOpen(rawState, value, date, catalog) {
    return blockedReason(sanitizeState(rawState, catalog), validId(value, catalog), date) === null;
  }

  function open(rawState, value, date, catalog) {
    var state = sanitizeState(rawState, catalog);
    var id = validId(value, catalog);
    var reason = blockedReason(state, id, date);
    if (reason) return { ok: false, reason: reason, state: state };
    if (!Object.prototype.hasOwnProperty.call(state.opened, id)) state.opened[id] = todayKey(date);
    return { ok: true, state: state };
  }

  function randomUnopened(rawState, random, catalog) {
    var state = sanitizeState(rawState, catalog);
    var ids = catalog || Array.from({ length: TOTAL }, function (_, index) { return index + 1; });
    var available = Array.from(ids).filter(function (id) {
      return !Object.prototype.hasOwnProperty.call(state.opened, id);
    });
    if (!available.length) return null;
    var value = Number((random || Math.random)());
    var fraction = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    return available[Math.min(available.length - 1, Math.floor(fraction * available.length))];
  }

  return Object.freeze({
    TOTAL: TOTAL, START_DATE: START_DATE, todayKey: todayKey,
    createState: createState, sanitizeState: sanitizeState, dayIndex: dayIndex,
    canOpen: canOpen, open: open, randomUnopened: randomUnopened
  });
});
