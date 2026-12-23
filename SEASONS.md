# Seasonal effects

A small, dependency-free effect layer for the hero: snow in winter, harvest leaves for Pongal,
rain in the monsoon and rising diya lights for Diwali. About 8 KB gzipped, loaded only after the
page is idle (see the small loader at the bottom of `index.html`).

| File | What it does |
| --- | --- |
| `seasons.config.js` | Dates, particle counts, sizes, colours and on/off flag per season. Edit this one. |
| `seasons.js` | The canvas effect, snow caps and nav toggle. No need to touch it for date changes. |
| `seasons.css` | Styles for the canvas, caps and toggle. Linked from every page. |

## Pages

- Every page sets `<body data-season-target="viewport">`: one fixed canvas over the whole window,
  under the sticky nav, so the snow follows you down the page.
- Remove that attribute on `index.html` to go back to hero-only snow (`targets` in the config).
- To add it to a new page: link `seasons.css` in the head, copy the loader `<script>` from the bottom
  of any page, add the toggle `<button data-fx-toggle ...>` to its nav, and set
  `data-season-target="viewport"` on `<body>`.

## Winter snowfall

Modelled on the [let-it-snow](https://github.com/ITlearning/claude-code-let-it-snow) plugin for
Claude Code (MIT): three depth layers (far flakes small, faint and slow; near ones bigger and
quicker), a density of 132 flakes per 1600×1000 of screen, a gentle sway, plain white flakes in the
dark theme and white with a thin blue-grey rim in the light theme. Tune `density` and `layers` in
the winter entry of `seasons.config.js`.

## Change season dates or turn one off

Open `seasons.config.js` and edit the season's `ranges` or set `enabled: false`.

- `"MM-DD"` pairs repeat every year and may wrap the new year (`["12-01", "02-29"]`).
- `"YYYY-MM-DD"` pairs are one-off, for festivals whose date moves. **Diwali ships with a placeholder
  range (`2027-10-27` to `2027-11-02`); set the real dates before it goes live.**
- The first enabled season that matches wins, so Pongal (Jan 13–16) sits above winter and replaces
  the snow for those four days.

After editing any of these files, bump its `?v=` value in every page (first 8 characters of the file's
SHA-1, same as the other scripts) so browsers fetch the new copy:

```sh
sha1sum seasons.config.js seasons.js seasons.css | cut -c1-8
```

## Add a snow cap to an element

Add the `data-snowcap` attribute:

```html
<a href="#work" class="btn" data-snowcap>View projects</a>
```

The cap is drawn at the element's own width, sits on the flat part of its top edge and only appears
in a season with `snowcaps: true` (winter). Don't use it on elements with `overflow: hidden`: the cap
would be clipped. It's already on the orange primary buttons and the padded cards.

## Test each season

Add `?season=` to the URL:

- `/?season=winter`
- `/?season=pongal`
- `/?season=monsoon`
- `/?season=diwali`
- `/?season=none` (no effect)

`#season-winter` style hashes also work, for places that strip query strings.

## Interaction

- Moving the mouse nudges nearby particles out of the way; they ease back to their
  path. Tune `R` (radius) and `PUSH` (strength) near the top of the interaction block in `seasons.js`.
- Clicking or tapping anywhere throws a small puff of the season's particles (snowflakes,
  leaves or sparks) that fades in about a second. Rain ignores the pointer.
- Hover snow (winter): hovering a button, chip or capped element with a mouse puts a snow cap on it
  (if it doesn't have one) and keeps a thin stream of small flakes falling from its bottom edge until
  the pointer leaves, like LeetCode's winter theme. Which elements react is `hoverTargets` in the
  config.
- Snow pile (winter, like Claude's holiday input box): flakes that land on a `data-snowpile`
  element build up along its top edge as an uneven heap (up to 10px). A snowball sits on each heap:
  drag it with the mouse (or tap it on touch, or just brush the mouse against it) and it rolls,
  clears a track through the snow and grows as it picks snow up. Falling snow slowly fills the
  track back in. It's on the contact form card (desktop) and the message box (mobile); add
  `data-snowpile` to any element to give it one. Tune `MAXH`, `BALL` and friction at the top of the
  "snow piles" block in `seasons.js`.
- Pressing a permanent snow cap brushes it off in a burst of snow; it settles back after 6 seconds.
- All of it is off with reduced motion (a pressed cap still disappears and comes back, without animation), and the canvas still never takes clicks: the pointer is read on
  `window`.

## Behaviour notes

- The toggle (snowflake icon in both navs) hides the effect and remembers the choice in
  `localStorage` under `seasonal-effects`. It only appears while a season is active.
- With reduced motion on, nothing animates: a few static particles and the caps are shown (rain
  shows nothing). Changing the setting while the page is open is picked up.
- The animation pauses when the tab is hidden or the hero scrolls out of view, caps the pixel
  ratio at 2 and redraws on resize. The canvas is `aria-hidden` and ignores the pointer.
