/*
 * Seasonal effects config. Edit dates, counts and colours here; seasons.js never needs to change.
 *
 * ranges: list of [start, end] pairs, both inclusive, in the visitor's local date.
 *   "MM-DD"       repeats every year. A range may wrap the new year, e.g. ["12-01", "02-29"].
 *   "YYYY-MM-DD"  a one-off range for a single year (use this for festivals whose date moves).
 * The FIRST enabled season whose range matches wins, so keep short festivals above long seasons.
 *
 * count:    [min, max] particles on desktop; countMobile the same for screens <= 640px wide.
 * duration: [min, max] seconds for one particle to cross the screen (fall for snow/rain, rise for diyas).
 * size:     [min, max] particle size in px.
 * alpha:    [min, max] opacity.
 */
window.SEASONS_CONFIG = {
  storageKey: 'seasonal-effects', // localStorage key for the ambient seasons' on/off toggle
  // "Let it snow" Easter egg (snow.js), loaded only when turned on. Its look and physics are tuned
  // in CONFIG at the top of snow.js. Bump the ?v= values when those files change.
  snow: { src: 'snow.js?v=9f3a92b2', css: 'snow.css?v=0e60675d', sessionKey: 'let-it-snow' },
  seasons: [
    {
      id: 'pongal', enabled: true,
      ranges: [['01-13', '01-16']],
      count: [14, 20], countMobile: [8, 12],
      duration: [16, 26], size: [3, 9], alpha: [0.55, 0.9],
      colors: ['#C2410C', '#F97316', '#D97706', '#EAB308']
    },
    {
      // Winter doesn't play by itself: it's the opt-in "Let it snow" Easter egg (snow.js), started
      // from the nav's snowflake button or Ctrl+Shift+S. Outside every range below the button does
      // the same, so the Easter egg is there all year.
      id: 'winter', enabled: true, easterEgg: true,
      ranges: [['12-01', '02-29']] // to the end of February, leap years included
    },
    {
      id: 'monsoon', enabled: true,
      ranges: [['06-15', '09-15']],
      count: [45, 60], countMobile: [20, 28],
      duration: [0.9, 1.5], size: [14, 26], alpha: [0.2, 0.2],
      colors: ['#5B6B7F']
    },
    {
      id: 'diwali', enabled: true,
      // Set the real dates each year. Placeholder below: check the calendar before going live.
      ranges: [['2027-10-27', '2027-11-02']],
      count: [16, 24], countMobile: [8, 12],
      duration: [10, 18], size: [2, 4], alpha: [0.6, 1],
      colors: ['#F97316', '#FBBF24', '#FDE68A']
    }
  ]
};
