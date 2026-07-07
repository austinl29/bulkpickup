// Shared scheduling logic for both cities. Loaded as a plain <script> in the
// browser (attaches to window.Schedule) and required as CommonJS from the
// Vercel serverless function that sends the daily push (module.exports).
(function (root, factory) {
  var mod = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = mod;
  } else {
    root.Schedule = mod;
  }
})(typeof self !== "undefined" ? self : this, function () {
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function toDate(s) { var p = s.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(d, n) { var r = new Date(d); r.setDate(r.getDate() + n); return r; }
  function isoDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function fmt(d) { return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  function startOfDay(d) { var r = new Date(d); r.setHours(0, 0, 0, 0); return r; }

  var DAY_OFFSET = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4 };

  // 4th Thursday of November; Christmas week = week (Mon-Sun) containing Dec 25.
  function isHolidayWeekMonday(mon) {
    var year = mon.getFullYear();
    var month = mon.getMonth(); // 0-indexed
    if (month === 10) {
      // find 4th Thursday of November
      var d = new Date(year, 10, 1);
      var thursdays = [];
      while (d.getMonth() === 10) {
        if (d.getDay() === 4) thursdays.push(new Date(d));
        d = addDays(d, 1);
      }
      var thanksgiving = thursdays[3];
      var weekStart = addDays(thanksgiving, -3); // Monday of that week
      if (isoDate(weekStart) === isoDate(mon)) return true;
    }
    if (month === 11) {
      var christmas = new Date(year, 11, 25);
      var dow = christmas.getDay(); // 0=Sun..6=Sat
      var mondayOffset = dow === 0 ? -6 : 1 - dow;
      var xmasWeekMonday = addDays(christmas, mondayOffset);
      if (isoDate(xmasWeekMonday) === isoDate(mon)) return true;
    }
    return false;
  }

  function mondaysInMonth(year, month) {
    var out = [];
    var d = new Date(year, month, 1);
    while (d.getMonth() === month) {
      if (d.getDay() === 1) out.push(new Date(d));
      d = addDays(d, 1);
    }
    return out;
  }

  // ---- Scottsdale: nth-Monday pattern, area1 nudges to 5th Monday if the
  // 4th Monday's week hits Thanksgiving/Christmas.
  var SCOTTSDALE_ORDER = ["area2", "area3", "area4", "area1"];
  function projectScottsdaleMonth(year, month) {
    var mondays = mondaysInMonth(year, month);
    var map = {};
    SCOTTSDALE_ORDER.forEach(function (key, i) {
      map[key] = mondays[i] || mondays[mondays.length - 1];
    });
    if (mondays.length >= 5 && isHolidayWeekMonday(mondays[3])) {
      map.area1 = mondays[4];
    }
    return map;
  }

  // ---- Gilbert: fixed weekly rotation D->E->A->B->C, skipping holiday weeks.
  var GILBERT_ORDER = ["zoneD", "zoneE", "zoneA", "zoneB", "zoneC"];
  function projectGilbertFrom(lastKnown, throughDate) {
    // lastKnown: { zoneKey, mon } most recent confirmed Monday across all zones
    var idx = GILBERT_ORDER.indexOf(lastKnown.zoneKey);
    var mon = addDays(lastKnown.mon, 7);
    var out = [];
    while (mon <= throughDate) {
      if (!isHolidayWeekMonday(mon)) {
        idx = (idx + 1) % GILBERT_ORDER.length;
        out.push({ zoneKey: GILBERT_ORDER[idx], mon: new Date(mon) });
      }
      mon = addDays(mon, 7);
    }
    return out;
  }

  function buildWindow(mon, scoutOffsetDays, collectEndDate, verified) {
    return {
      mon: mon,
      scoutStart: addDays(mon, scoutOffsetDays),
      collectEnd: collectEndDate,
      verified: verified
    };
  }

  // Returns { active: {state, window} | null, upcoming: {window, daysOut} }
  // for a single area/zone given its list of window objects, sorted by mon.
  function pickForToday(windows, today) {
    windows.sort(function (a, b) { return a.mon - b.mon; });
    for (var i = 0; i < windows.length; i++) {
      var w = windows[i];
      if (today >= w.scoutStart && today <= w.collectEnd) {
        return { active: { state: today >= w.mon ? "live" : "scout", window: w }, upcoming: null };
      }
    }
    var next = windows.filter(function (w) { return w.scoutStart > today; })[0];
    if (next) {
      var daysOut = Math.round((next.scoutStart - today) / 86400000);
      return { active: null, upcoming: { window: next, daysOut: daysOut } };
    }
    return { active: null, upcoming: null };
  }

  function scottsdaleWindowsForArea(data, areaKey, today) {
    var area = data.scottsdale.areas[areaKey];
    var windows = (area.confirmed_dates_2026 || []).map(function (s) {
      var mon = toDate(s);
      return buildWindow(mon, -3, addDays(mon, 4), true);
    });
    // Extend with projected months so there's always an "upcoming" to show.
    var last = windows.length ? windows[windows.length - 1].mon : startOfDay(today);
    var cursor = new Date(last.getFullYear(), last.getMonth() + 1, 1);
    for (var i = 0; i < 6 && windows[windows.length - 1].mon < addDays(today, 60); i++) {
      var map = projectScottsdaleMonth(cursor.getFullYear(), cursor.getMonth());
      var mon = map[areaKey];
      if (mon > last) {
        windows.push(buildWindow(mon, -3, addDays(mon, 4), false));
      }
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }
    return windows;
  }

  function gilbertWindowsForZone(data, zoneKey, today) {
    var zone = data.gilbert.zones[zoneKey];
    var windows = (zone.confirmed_dates_2026 || []).map(function (s) {
      var mon = toDate(s);
      var offset = DAY_OFFSET[zone.regular_day];
      return buildWindow(mon, -2, addDays(mon, offset), true);
    });
    // Find the most recent confirmed Monday across ALL zones to project forward from.
    var allLast = null;
    Object.keys(data.gilbert.zones).forEach(function (zk) {
      var dates = data.gilbert.zones[zk].confirmed_dates_2026 || [];
      dates.forEach(function (s) {
        var mon = toDate(s);
        if (!allLast || mon > allLast.mon) allLast = { zoneKey: zk, mon: mon };
      });
    });
    if (allLast) {
      var projected = projectGilbertFrom(allLast, addDays(today, 90));
      projected.filter(function (p) { return p.zoneKey === zoneKey; }).forEach(function (p) {
        var offset = DAY_OFFSET[zone.regular_day];
        windows.push(buildWindow(p.mon, -2, addDays(p.mon, offset), false));
      });
    }
    return windows;
  }

  // Top-level: compute status for every area/zone in both cities.
  function computeAll(data, today) {
    today = startOfDay(today || new Date());
    var results = { scottsdale: [], gilbert: [] };

    Object.keys(data.scottsdale.areas).forEach(function (key) {
      var area = data.scottsdale.areas[key];
      var windows = scottsdaleWindowsForArea(data, key, today);
      var picked = pickForToday(windows, today);
      results.scottsdale.push({
        city: "scottsdale",
        key: key,
        label: area.label,
        region: area.region,
        destinations: area.destinations,
        active: picked.active,
        upcoming: picked.upcoming
      });
    });

    Object.keys(data.gilbert.zones).forEach(function (key) {
      var zone = data.gilbert.zones[key];
      var windows = gilbertWindowsForZone(data, key, today);
      var picked = pickForToday(windows, today);
      results.gilbert.push({
        city: "gilbert",
        key: key,
        label: zone.label,
        region: "Zone " + zone.label.replace("Zone ", "") + " — regular trash day " + zone.regular_day,
        destinations: zone.destinations,
        active: picked.active,
        upcoming: picked.upcoming
      });
    });

    return results;
  }

  return {
    toDate: toDate,
    addDays: addDays,
    fmt: fmt,
    isoDate: isoDate,
    startOfDay: startOfDay,
    computeAll: computeAll
  };
});
