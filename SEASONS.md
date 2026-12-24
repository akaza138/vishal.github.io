# Seasonal effects and "Let it snow"

Two things share the snowflake button in every nav:

- **Let it snow** (`snow.js`, `snow.css`): an opt-in winter Easter egg. Snow falls, settles on the
  page, and visitors can scoop it into snowballs, throw and roll them, and build a snowman. It's
  off until someone turns it on.
- **Ambient seasons** (`seasons.js`): Pongal, monsoon and Diwali play by themselves on their dates.

| File | What it does |
| --- | --- |
| `seasons.config.js` | Season dates, colours and on/off flags, plus where `snow.js` lives. Edit this for dates. |
| `seasons.js` | Picks the season, runs the ambient effects, wires the snowflake button and Ctrl+Shift+S, loads `snow.js` on demand. |
| `seasons.css` | The ambient canvas and the nav button. Linked from every page. |
| `snow.js` | Let it snow: snowfall, settled snow, snowballs, snowman, control panel. Tunables in `CONFIG` at the top. |
| `snow.css` | The snow panel and intro message. Loaded by `snow.js` only when the snow is turned on. |

Nothing snow-related loads until the visitor asks for it: the page itself only pays for
`seasons.js` (about 4 KB gzipped, loaded after the page is idle). `snow.js` is about 14 KB gzipped.

## Let it snow

**Turning it on and off**

- The snowflake button in the nav, or **Ctrl+Shift+S** anywhere on the page. (Firefox and Edge use
  Ctrl+Shift+S for their own screenshot tools, so there the shortcut may not reach the page; the
  button always works.)
- A short message appears: "Let it snow! ❄ Collect some snow and build your own snowman."
- It stays on for the rest of the browser session (sessionStorage), across pages, and is off again
  in a new session. Pause and the panel's folded state are remembered for the session too.
- During Pongal, monsoon or Diwali the button controls that season's effect instead; Ctrl+Shift+S
  still brings the snow, and the seasonal effect steps aside while it's on.

**What visitors can do**

- Snow falls with gravity, gusty wind and a gentle sway; near flakes are bigger and quicker. Moving
  the mouse stirs the flakes around it.
- Snow settles on cards, buttons, the nav's buttons, section borders and along the bottom of the
  screen, building up into soft, uneven banks (kept to a few px on elements so text stays readable).
- Press on settled snow and drag through it to scoop up a snowball; it grows as it collects. Let go
  while moving to throw it, or hold still to drop it.
- Snowballs fall, bounce with a puff of snow, roll along whatever they land on and pick up snow as
  they roll, knock into each other, and stack when one lands on another.
- Three stacked snowballs become a snowman (or press **Build snowman** once there are three). It
  blinks, sways slightly, sheds a little snow dust, and can be dragged somewhere else.
- The panel (bottom right; folded by default on phones):
  - Pause / resume snowfall
  - Clear snow (settled snow and loose snowballs)
  - Roll a snowball: makes a big, medium or small ball on the bottom drift, so keyboard and
    touch users can build a snowman too
  - Build snowman
  - Snowman accessories: eyes, carrot nose, buttons, arms, scarf, hat
  - Remove snowman
  - × turns the snow off

**Things it never does**

- The canvas never takes pointer events. A press only belongs to the snow when it lands on settled
  snow (at an element's top edge), a snowball or the snowman; any other click, tap, scroll or text
  selection goes to the page as normal.
- With reduced motion on, snow doesn't fall: the banks are drawn still and a little deeper, and
  snowballs and the snowman only move when the visitor moves them. Switching the setting while the
  page is open is picked up.
- The loop runs only while something moves and stops when the tab is hidden. Turning the snow off
  removes the canvas, panel and every listener.

**Tuning** (top of `snow.js`, `CONFIG`): `surfaces` (which elements collect snow), `density`
(flakes per 1600×1000 px), `surfaceMax` / `groundMax` (bank heights), `gain` (how fast it builds up),
`gravity`, `maxBalls`, `maxRadius`, the intro `message` and the accessory list.

## Change season dates or turn one off

Open `seasons.config.js` and edit the season's `ranges` or set `enabled: false`.

- `"MM-DD"` pairs repeat every year and may wrap the new year (`["12-01", "02-29"]`).
- `"YYYY-MM-DD"` pairs are one-off, for festivals whose date moves. **Diwali ships with a placeholder
  range (`2027-10-27` to `2027-11-02`); set the real dates before it goes live.**
- The first enabled season that matches wins, so Pongal (Jan 13–16) sits above winter.
- Winter is marked `easterEgg: true`: in its range nothing plays by itself, and the button offers
  the snow. Outside every range the button still offers the snow.

## Versions

Every script and stylesheet is linked with `?v=` and the first 8 characters of its SHA-1, so
browsers fetch the new copy after a change. `snow.js` and `snow.css` are versioned inside
`seasons.config.js` (the `snow` entry); the others in each page's HTML.

```sh
sha1sum seasons.config.js seasons.js seasons.css snow.js snow.css | cut -c1-8
```

## Test it

- `?snow=on` starts the snow straight away, e.g. `/index.html?snow=on`.
- `?season=winter|pongal|monsoon|diwali|none` forces a season (`#season-pongal` also works).
- Things to try: scoop along the top of a card; throw a ball at another; roll three balls with the
  panel and press Build snowman, or drop them on each other; drag the snowman; toggle accessories;
  switch the theme; pause and clear; turn on reduced motion in your OS; try it on a phone.

## Adding a page

Link `theme.css`, `seasons.css`, copy the snowflake `<button class="fx" data-fx-toggle>` (with its SVG) into the nav from the
existing pages, and copy the idle loader from the bottom of `index.html`.

## Ambient seasons

- Pongal (Jan 13–16): slow orange and gold sugarcane leaves and kolam dots.
- Monsoon (Jun 15 – Sep 15): thin diagonal rain streaks at 20% opacity.
- Diwali (dates in the config): warm diya lights that float up and fade.

They draw on one fixed canvas, nudge away from the mouse, puff on a click, pause when the tab is
hidden, and stay still with reduced motion. The snowflake button turns them off and on, remembered
in localStorage under `seasonal-effects`.
