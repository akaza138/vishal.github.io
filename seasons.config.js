/*
 * Seasonal effects config. Edit dates, counts and colours here; seasons.js never needs to change.
 *
 * ranges: list of [start, end] pairs, both inclusive, in the visitor's local date.
 *   "MM-DD"       repeats every year. A range may wrap the new year, e.g. ["12-01", "02-29"].
 *   "YYYY-MM-DD"  a one-off range for a single year (use this for festivals whose date moves).
 * The FIRST enabled season whose range matches wins, so keep short festivals above long seasons.
 *
 * count:    [min, max] particles on desktop; countMobile the same for screens <= 640px wide.
 * duration: [min, max] seconds for one particle to cross the hero (fall for snow/rain, rise for diyas).
 * size:     [min, max] particle size in px.
 * alpha:    [min, max] opacity.
 */
window.SEASONS_CONFIG = {
  // Hero-only mode: the canvas covers the first visible one of these. Not used while a page sets
  // <body data-season-target="viewport"> (every page does now: snow over the whole window).
  targets: ['#top', '#m-top'],
  storageKey: 'seasonal-effects', // localStorage key for the on/off toggle
  // Winter: hovering any of these with a mouse caps it with snow and lets flakes fall from it.
  hoverTargets: '[data-snowcap], .btn, .chip',
  // Winter: elements where landing snow piles up (the contact form's message box).
  pileTargets: '[data-snowpile]',
  seasons: [
    {
      id: 'pongal', enabled: true,
      ranges: [['01-13', '01-16']],
      count: [14, 20], countMobile: [8, 12],
      duration: [16, 26], size: [3, 9], alpha: [0.55, 0.9],
      colors: ['#C2410C', '#F97316', '#D97706', '#EAB308']
    },
    {
      id: 'winter', enabled: true,
      ranges: [['12-01', '02-29']], // to the end of February, leap years included
      // Snowfall modelled on the let-it-snow plugin for Claude Code (MIT, github.com/ITlearning/claude-code-let-it-snow):
      // three depth layers, density per 1600x1000 of screen, white flakes with a blue-grey rim in light mode.
      density: 132,
      layers: [ // weight = share of flakes; r = radius px; fall = s to cross one screen; sway = s per side, swayPx = reach
        { weight: 70, r: [1.2, 2.1], alpha: 0.45, fall: 46, sway: 9, swayPx: 22 },
        { weight: 44, r: [2.2, 3.3], alpha: 0.7, fall: 30, sway: 6.5, swayPx: 22 },
        { weight: 18, r: [3.6, 5.6], alpha: 0.9, fall: 19, sway: 5, swayPx: 22 }
      ],
      count: [40, 60], countMobile: [20, 25], // used only if density is removed
      duration: [9, 19], size: [2, 7], alpha: [0.5, 1],
      colors: ['#C9D4E0', '#DCE4EE', '#EEF2F7', '#FFFFFF'],
      snowcaps: true,
      snowpile: true  // snow builds up on [data-snowpile] elements, with a rollable snowball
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
