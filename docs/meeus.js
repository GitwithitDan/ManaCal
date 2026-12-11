// Equinoxes and solstices for a year, Meeus "Astronomical Algorithms" ch. 27 (valid 1000-3000 AD).
// Returns UTC Date objects (TT treated as UT; the ~1 minute difference does not matter at day resolution).
(function (root) {
  'use strict';
  var TERMS = [
    [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
    [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
    [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
    [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
    [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
    [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074]
  ];
  var RAD = Math.PI / 180;

  function jde0(year, k) {
    var Y = (year - 2000) / 1000;
    var Y2 = Y * Y, Y3 = Y2 * Y, Y4 = Y3 * Y;
    switch (k) {
      case 0: return 2451623.80984 + 365242.37404 * Y + 0.05169 * Y2 - 0.00411 * Y3 - 0.00057 * Y4;
      case 1: return 2451716.56767 + 365241.62603 * Y + 0.00325 * Y2 + 0.00888 * Y3 - 0.00030 * Y4;
      case 2: return 2451810.21715 + 365242.01767 * Y - 0.11575 * Y2 + 0.00337 * Y3 + 0.00078 * Y4;
      default: return 2451900.05952 + 365242.74049 * Y - 0.06223 * Y2 - 0.00823 * Y3 + 0.00032 * Y4;
    }
  }

  function event(year, k) {
    var J0 = jde0(year, k);
    var T = (J0 - 2451545.0) / 36525;
    var W = (35999.373 * T - 2.47) * RAD;
    var dL = 1 + 0.0334 * Math.cos(W) + 0.0007 * Math.cos(2 * W);
    var S = 0;
    for (var i = 0; i < TERMS.length; i++) S += TERMS[i][0] * Math.cos((TERMS[i][1] + TERMS[i][2] * T) * RAD);
    var jde = J0 + (0.00001 * S) / dL;
    return new Date((jde - 2440587.5) * 86400000);
  }

  function seasons(year) {
    return [
      { key: 'march-equinox', name: 'March equinox', date: event(year, 0) },
      { key: 'june-solstice', name: 'June solstice', date: event(year, 1) },
      { key: 'september-equinox', name: 'September equinox', date: event(year, 2) },
      { key: 'december-solstice', name: 'December solstice', date: event(year, 3) }
    ];
  }

  var api = { seasons: seasons, event: event };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Meeus = api;
})(typeof window !== 'undefined' ? window : this);
