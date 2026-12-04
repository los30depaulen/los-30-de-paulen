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

  function createICS(time, url, date) {
    if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new RangeError('Elige una hora válida en formato HH:mm.');
    }
    var now = date === undefined ? new Date() : new Date(date);
    if (Number.isNaN(now.getTime())) throw new RangeError('La fecha no es válida.');
    var today = localDay(now);
    if (today > LAST_DAY) return null;
    var start = today < FIRST_DAY ? FIRST_DAY : today;
    var href = safeURL(url);
    var compactTime = time.replace(':', '') + '00';
    var stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    var description = 'Paulen, tienes una pequeña sorpresa de tus amigas. Abre el regalo y elige una casilla.';
    if (href) description += '\nTu regalo: ' + href;
    description += '\nRecordatorio de calendario. Los avisos dependen de la configuración de tu calendario.';

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Para Paulen//365 sorpresas//ES',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Para Paulen',
      'X-WR-TIMEZONE:Europe/Madrid',
      'BEGIN:VTIMEZONE',
      'TZID:Europe/Madrid',
      'X-LIC-LOCATION:Europe/Madrid',
      'BEGIN:DAYLIGHT',
      'DTSTART:20260329T020000',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'TZNAME:CEST',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
      'END:DAYLIGHT',
      'BEGIN:STANDARD',
      'DTSTART:20261025T030000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
      'TZNAME:CET',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
      'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
      'UID:paulen-365-20261117-' + time.replace(':', '') + '@regalo.local',
      'DTSTAMP:' + stamp,
      'DTSTART;TZID=Europe/Madrid:' + start.replace(/-/g, '') + 'T' + compactTime,
      'DURATION:PT5M',
      // The upper bound is the final second of November 16 in Madrid (CET).
      'RRULE:FREQ=DAILY;UNTIL=20271116T225959Z'
    ];

    // 02:xx does not exist on the spring clock change. A recurrence skips
    // nonexistent times, so explicitly include 03:xx that day in UTC.
    if (time.slice(0, 2) === '02' && start <= '2027-03-28') {
      lines.push('RDATE:20270328T01' + time.slice(3) + '00Z');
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

  function download(time, url) {
    var content = createICS(time, url);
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
