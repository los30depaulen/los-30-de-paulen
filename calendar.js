(function (root, factory) {
  'use strict';
  var calendar = factory();
  if (typeof module === 'object' && module.exports) module.exports = calendar;
  if (root) root.PaulenCalendar = calendar;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var FIRST_DAY = '2026-11-17';
  var LAST_DAY = '2027-11-16';
  var formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  var madridHour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23'
  });
  var encoder = new TextEncoder();

  function localDay(date) {
    var parts = formatter.formatToParts(date);
    return ['year', 'month', 'day'].map(function (type) {
      return parts.find(function (part) { return part.type === type; }).value;
    }).join('-');
  }

  function escapeText(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/\r\n|\n|\r/g, '\\n')
      .replace(/;/g, '\\;').replace(/,/g, '\\,');
  }

  // RFC 5545 content lines use CRLF and a maximum of 75 UTF-8 octets.
  function foldLine(line) {
    var result = '';
    var length = 0;
    for (var character of line) {
      var size = encoder.encode(character).length;
      if (length + size > 75) {
        result += '\r\n ';
        length = 1;
      }
      result += character;
      length += size;
    }
    return result;
  }

  function safeURL(value) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string' || /[\r\n\0]/.test(value)) {
      throw new TypeError('El enlace del regalo no es válido.');
    }
    var parsed;
    try { parsed = new URL(value); } catch (_) {
      throw new TypeError('El enlace del regalo no es válido.');
    }
    if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
      throw new TypeError('El enlace debe ser una página web o un archivo local.');
    }
    return parsed.href;
  }

  function dayDate(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    var date = new Date(day + 'T00:00:00Z');
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day ? null : date;
  }

  function compactDay(day) { return day.replace(/-/g, ''); }

  function lastSunday(year, month) {
    var date = new Date(String(year).padStart(4, '0') + '-' + String(month + 1).padStart(2, '0') + '-01T00:00:00Z');
    date.setUTCDate(0);
    date.setUTCDate(date.getUTCDate() - date.getUTCDay());
    return date.toISOString().slice(0, 10);
  }

  function createICS(time, url, date, range) {
    if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new RangeError('Elige una hora válida en formato HH:mm.');
    }
    var now = date === undefined ? new Date() : new Date(date);
    if (Number.isNaN(now.getTime())) throw new RangeError('La fecha no es válida.');
    var first = range ? range.startDate : FIRST_DAY;
    var last = range ? range.endDate : LAST_DAY;
    var firstDate = dayDate(first);
    var lastDate = dayDate(last);
    if (!firstDate || !lastDate || last < first) throw new RangeError('El periodo de sorpresas no es válido.');
    var today = localDay(now);
    if (today > last) return null;
    var start = today < first ? first : today;
    var days = (lastDate - firstDate) / 86400000 + 1;
    var zoneYear = Math.max(1, firstDate.getUTCFullYear() - 1);
    // At local midnight Madrid has the same offset as at noon on the final day.
    var offset = Number(madridHour.format(new Date(last + 'T12:00:00Z'))) - 12;
    var until = compactDay(last) + 'T' + String(23 - offset).padStart(2, '0') + '5959Z';
    var href = safeURL(url);
    var compactTime = time.replace(':', '') + '00';
    var stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    var description = 'Paulen, tienes una pequeña sorpresa de tus amigas. Abre el regalo y elige una casilla.';
    if (href) description += '\nTu regalo: ' + href;
    description += '\nRecordatorio de calendario. Los avisos dependen de la configuración de tu calendario.';

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Para Paulen//' + days + ' sorpresas//ES',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Para Paulen',
      'X-WR-TIMEZONE:Europe/Madrid',
      'BEGIN:VTIMEZONE',
      'TZID:Europe/Madrid',
      'X-LIC-LOCATION:Europe/Madrid',
      'BEGIN:DAYLIGHT',
      'DTSTART:' + compactDay(lastSunday(zoneYear, 3)) + 'T020000',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'TZNAME:CEST',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
      'END:DAYLIGHT',
      'BEGIN:STANDARD',
      'DTSTART:' + compactDay(lastSunday(zoneYear, 10)) + 'T030000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
      'TZNAME:CET',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
      'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
      'UID:paulen-' + days + '-' + compactDay(first) + '-' + time.replace(':', '') + '@regalo.local',
      'DTSTAMP:' + stamp,
      'DTSTART;TZID=Europe/Madrid:' + compactDay(start) + 'T' + compactTime,
      'DURATION:PT5M',
      'RRULE:FREQ=DAILY;UNTIL=' + until
    ];

    // 02:xx does not exist on the spring clock change. A recurrence skips
    // nonexistent times, so explicitly include 03:xx that day in UTC.
    if (time.slice(0, 2) === '02') {
      for (var year = Number(start.slice(0, 4)); year <= lastDate.getUTCFullYear(); year += 1) {
        var transition = lastSunday(year, 3);
        if (start <= transition && transition <= last) {
          lines.push('RDATE:' + compactDay(transition) + 'T01' + time.slice(3) + '00Z');
        }
      }
    }

    lines.push('SUMMARY:' + escapeText('Una sorpresa para Paulen'));
    lines.push('DESCRIPTION:' + escapeText(description));
    if (href) lines.push('URL:' + href);
    lines.push(
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:PT0S',
      'DESCRIPTION:' + escapeText('Paulen, hay una sorpresa esperando por ti.'),
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    );
    return lines.map(foldLine).join('\r\n') + '\r\n';
  }

  function download(time, url, range) {
    var content = createICS(time, url, undefined, range);
    if (!content || typeof document === 'undefined') return false;
    var blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    var objectURL = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = objectURL;
    link.download = 'paulen-recordatorio.ics';
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(objectURL); }, 1000);
    return true;
  }

  return Object.freeze({ createICS: createICS, download: download });
});
