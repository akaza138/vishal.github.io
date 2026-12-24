# Seasonal effects and "Let it snow"

Two things share the snowflake button in every nav:

- **Let it snow** (`snow.js`, `snow.css`): an opt-in winter Easter egg. Snow falls, piles up in a
  drift along the bottom of the screen, and visitors can scoop it into snowballs, throw and roll
  them, and build a snowman. It's off until someone turns it on.
- **Ambient seasons** (`seasons.js`): Pongal, monsoon and Diwali play by themselves on their dates.

| File | What it does |
| --- | --- |
| `seasons.config.js` | Season dates, colours and on/off flags, plus where `snow.js` lives. Edit this for dates. |
| `seasons.js` | Picks the season, runs the ambient effects, wires the snowflake button and Ctrl+Shift+S, loads `snow.js` on demand. |
| `seasons.css` | The ambient canvas and the nav button. Linked from every page. |
| `snow.js` | Let it snow: snowfall, the bottom drift, snowballs, snowman. Tunables in `CONFIG` at the top. |
| `snow.css` | The snow canvas and intro message. Loaded by `snow.js` only when the snow is turned on. |

Nothing snow-related loads until the visitor asks for it: the page itself only pays for
`seasons.js` (about 4 KB gzipped, loaded after the page is idle). `snow.js` is about 12 KB gzipped.

## Let it snow

**Turning it on and off**

- The snowflake button in the nav, or **Ctrl+Shift+S** anywhere on the page. (Firefox and Edge use
  Ctrl+Shift+S for their own screenshot tools, so there the shortcut may not reach the page; the
  button always works.)
- A short message appears: "Let it snow! ❄ Collect some snow and build your own snowman."
- It stays on for the rest of the browser session (sessionStorage), across pages, and is off again
  in a new session. There's no panel: the snowflake button (or the shortcut) is the only control.
- During Pongal, monsoon or Diwali the button controls that season's effect instead; Ctrl+Shift+S
  still brings the snow, and the seasonal effect steps aside while it's on.

**What visitors can do**

- Flakes are small irregular ice chips (light blue on the light theme, white on dark) that tumble
  and flutter as they fall, with gravity, gusty wind and a gentle sway; near flakes are bigger and quicker. Moving
  the mouse stirs the flakes around it.
- Snow settles only along the bottom of the screen, building up into a soft, uneven drift. It
  doesn't settle on buttons, cards or anything else on the page.
- Press on the drift and drag through it to scoop up a snowball; it grows as it collects. Let go
  while moving to throw it, or hold still to drop it.
- Snowballs fall, bounce with a puff of snow, roll along whatever they land on and pick up snow as
  they roll, and knock into each other.
- Drop one snowball onto another and they become a simple two-ball snowman of packed, grainy snow
  with coal eyes, a carrot nose and twig arms. Its face turns to look at the mouse. It blinks, sways
  slightly, sheds a little snow dust, and can be dragged somewhere else.
- When the bottom drift gets too deep (on average `plowAt` × `groundMax`), a snowplow drives across
  from the right: its blade scrapes the drift up and sprays snow, the dump bed fills, the wheels
  turn, the body bounces on its springs, the beacon flashes and the exhaust puffs. It scoops up
  loose snowballs in its way, and snowmen it reaches collapse and are swept up with the drift. Then the snow builds
  up again. With reduced motion the drift is simply cleared.
- Up to four snowmen can stand at once; building a fifth makes the oldest crumble.
- Dropping or throwing a third snowball onto a snowman knocks it down: it crumbles into a heap of
  snow where it stood. Turning the snow off removes them all.

**Things it never does**

- The canvas never takes pointer events. A press only belongs to the snow when it lands on the
  drift at the bottom edge, a snowball or the snowman; any other click, tap, scroll or text
  selection goes to the page as normal.
- With reduced motion on, snow doesn't fall: the banks are drawn still and a little deeper, and
  snowballs and the snowman only move when the visitor moves them. Switching the setting while the
  page is open is picked up.
- Turning the snow off melts it away over about two seconds (the drift sinks, snowballs shrink,
  snowmen slump and fade, flakes fade out), then removes the canvas, the message and every
  listener. Turning it back on during the melt stops the melt. With reduced motion it goes at once.
- The loop runs only while something moves and stops when the tab is hidden.

**Tuning** (top of `snow.js`, `CONFIG`): `surfaces` (empty, so only the bottom drift; a selector
such as `'.card, .btn'` lets snow settle on those too), `density`
(flakes per 1600×1000 px), `surfaceMax` / `groundMax` (bank heights), `gain` (how fast it builds up),
`gravity`, `maxBalls`, `maxRadius`, `maxSnowmen`, `plowAt` and the intro `message`.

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
- Things to try: scoop two balls from the bottom drift; throw one at the other; drop one onto
  the other for a snowman; move the mouse around it; drop a third ball on it; build five; drag a snowman; switch the theme; turn
  on reduced motion in your OS; try it on a phone.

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
