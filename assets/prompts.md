# Weather Tile Artwork Prompts & Color-Grading Recipe

All forecast and night-sky tiles in `assets/icons/*.jpg` (`480×360`, JPEG quality `86`) share a simplified **antique grandfather-clock celestial dial / vintage woodblock-engraving** style optimized for small-screen and Spectra color e-ink legibility.

## Shared Constraints (Apply to Every Prompt)
- Full-bleed `4:3` landscape composition; **no** text, numbers, clock hands, borders/frames, mountains, trees, or cartoon outlines.
- Keep the **bottom-left corner** unobstructed and darker so white temperature numerals read cleanly.
- Bold, simplified shapes that remain clear at ~120 px wide and under color e-ink dithering.

---

## Celestial & Daytime-Specific Tiles

### `clear-day.jpg`
> Generate a simplified, bold 4:3 weather tile icon for "Clear Sunny Day" in the style of an antique grandfather-clock celestial dial painting and vintage woodblock engraving. A single large, iconic antique gold-leaf radiant sun (classic celestial sunburst with alternating straight and wavy engraved rays, NO human face) positioned in the upper-right on a clean, bright daytime cerulean sky blue (distinctly lighter than midnight-navy night tiles). ZERO clouds, NO mountains or scenery. Keep the bottom-left corner unobstructed so white temperature text reads clearly. Clean saturated pigments for e-ink dithering. NO text, NO numbers, NO borders/frames, NO cartoon outlines.

### `clear-night.jpg`
> Generate a simplified, bold 4:3 weather tile icon for "Clear Starry Night" in the style of an antique grandfather-clock moonphase dial painting and vintage woodblock engraving. A single iconic antique gold-leaf crescent moon (NO human face) accompanied by several crisp gold-leaf 4- and 8-pointed stars on a clean, deep midnight-navy celestial sky. ZERO clouds, NO mountains or scenery. Keep the bottom-left corner clean dark midnight navy so white temperature text reads clearly. Clean saturated pigments for e-ink dithering. NO text, NO numbers, NO borders/frames, NO cartoon outlines.

### `partly-cloudy-day.jpg`
> Generate a simplified, bold 4:3 weather tile icon for "Partly Cloudy Day" in the style of an antique grandfather-clock celestial dial painting and vintage woodblock engraving. A bright antique gold-leaf radiant sun (NO human face) peeking boldly from behind one simplified engraved ivory-white cloud against a bright daytime cerulean sky blue (distinctly lighter than midnight-navy night tiles). NO mountains, NO trees, NO scenery. Keep the bottom-left corner unobstructed so white temperature text reads clearly. Clean saturated pigments for e-ink dithering. NO text, NO numbers, NO borders/frames, NO cartoon outlines.

---

## Shared Day/Night Base Tiles (`*-day.jpg` & `*-night.jpg`)

Generate **once** in neutral silver-gray daylight overcast, then derive both `-day.jpg` and `-night.jpg` via the color-grading recipe below so day and night share identical geometry.

### `cloudy` (`cloudy-day.jpg` / `cloudy-night.jpg`)
> Generate a simplified, bold 4:3 weather tile icon for "Overcast" in the style of an antique grandfather-clock celestial dial and vintage woodblock engraving. Use only 3 to 5 large, bold, simplified engraved cloud billows filling 100% of the frame (clean bold woodcut shading lines so it reads clearly at 120px wide and on lower-resolution e-ink screens). Bright daylight overcast silver-white and light cool gray clouds with crisp dark charcoal woodblock linework (NO blue sky gaps, NO sun, NO moon, NO mountains, NO trees). Keep the bottom-left corner slightly darker neutral gray for white temperature text.

### `snow` (`snow-day.jpg` / `snow-night.jpg`)
> Generate a simplified, bold 4:3 weather tile icon for "Snow" in the style of an antique grandfather-clock celestial dial and vintage woodblock engraving. A simple, bold engraved overcast cloud bank across the top quarter, with FEWER and MUCH BIGGER crisp ivory-white ornate 6-pointed snowflakes (only ~6 to 9 large, bold, distinct snowflakes plus a few big snow dots—avoid dense tiny specks) falling against a clean medium cool-gray overcast sky (NO blue sky, NO mountains, NO trees). Keep the bottom-left corner unobstructed medium-dark gray for white temperature text.

### `rain` (`rain-day.jpg` / `rain-night.jpg`)
> Generate a simplified, bold 4:3 weather tile icon for "Rain" in the style of an antique grandfather-clock celestial dial and vintage woodblock engraving. A simple, bold engraved overcast cloud bank across the top quarter, with LESS DENSE and WIDER bold diagonal rain streaks (roughly 12 to 18 thick, clearly separated bright white-and-silver diagonal rain strokes with crisp engraved edges—NOT fine hairlines or dense hatching) falling against a clean medium cool-gray overcast sky (NO blue sky, NO mountains, NO trees). Keep the bottom-left corner unobstructed medium-dark gray for white temperature text.

### `fog` (`fog-day.jpg` / `fog-night.jpg`)
> Generate a simplified, bold 4:3 weather tile icon for "Fog" in the style of an antique grandfather-clock celestial dial and vintage woodblock engraving. 4 to 6 bold, wide, simplified horizontal layered bands of ivory-white mist and cool silver-gray fog filling the entire frame with clean, widely spaced vintage woodblock horizontal engraving lines (NOT fine busy hatching). NO blue sky, NO sun, NO moon, NO mountains, NO trees. Keep the bottom-left corner slightly darker cool gray for white temperature text.

### `mix` (`mix-day.jpg` / `mix-night.jpg`)
> Generate a simplified, bold 4:3 weather tile icon for "Rain and Snow Mix" in the style of an antique grandfather-clock celestial dial and vintage woodblock engraving. A simple, bold engraved overcast cloud bank across the top quarter, with BOTH a few wide, bold diagonal bright-silver rain streaks AND 4 to 6 large, bold ivory-white 6-pointed snowflakes clearly separated and falling together against a clean medium cool-gray overcast sky (NO blue sky, NO mountains, NO trees). Keep the bottom-left corner unobstructed medium-dark gray for white temperature text.

### `storm` (`storm-day.jpg` / `storm-night.jpg`)
> Generate a simplified, bold 4:3 weather tile icon for "Thunderstorm" in the style of an antique grandfather-clock celestial dial and vintage woodblock engraving. A simple, bold engraved dark storm cloud bank across the top third, with ONE huge, unmistakable bright antique gold-leaf lightning bolt striking diagonally down through the center-right (bold wide bolt shape, clearly visible at 120px wide and on e-ink) and a few wide diagonal rain streaks against a clean medium-dark cool-gray overcast storm sky (NO blue sky, NO mountains, NO trees). Keep the bottom-left corner unobstructed dark gray for white temperature text.

---

## Unique Night-Only Tiles

### `partly-cloudy-night.jpg`
> Generate a simplified, bold 4:3 weather tile icon for "Partly Cloudy Night" in the style of an antique grandfather-clock moonphase dial painting and vintage woodblock engraving. One iconic antique gold-leaf crescent moon (NO human face) and a few crisp 4- and 8-pointed gold stars peeking boldly from behind ONE simple, bold engraved silver-slate cloud against a clean deep midnight-navy sky. NO mountains, NO trees, NO scenery. Keep the bottom-left corner dark midnight navy for white temperature text.

### `aurora-night.jpg` (High Likelihood)
> Generate a simplified, bold 4:3 weather tile icon for "Green Aurora Borealis Night" in the style of an antique grandfather-clock celestial dial painting and vintage woodblock engraving. Bold, sweeping vivid emerald-green aurora borealis ribbons and luminous vertical curtains dominating a clean deep midnight-navy starry sky with a few crisp gold-leaf stars (vivid emerald green on deep midnight navy—NO red, NO mountains, NO trees, NO clouds). Keep the bottom-left corner dark midnight navy for white temperature text.

### `aurora-night-red.jpg` (High Likelihood + High Intensity)
> Generate a simplified, bold 4:3 weather tile icon for "High-Intensity Red Aurora Borealis Night" in the style of an antique grandfather-clock celestial dial painting and vintage woodblock engraving. Dramatic, bold vivid crimson-red upper aurora borealis curtains with a bright emerald-green lower edge sweeping across a clean deep midnight-navy starry sky with a few crisp gold-leaf stars (NO mountains, NO trees, NO clouds). Keep the bottom-left corner dark midnight navy for white temperature text.

### `meteor-night.jpg`
> Generate a simplified, bold 4:3 weather tile icon for "Meteor Shower Night" in the style of an antique grandfather-clock celestial dial painting and vintage woodblock engraving. 4 to 6 bold, unmistakable bright antique gold-leaf and ivory-white shooting star / meteor streaks sweeping diagonally across a clean deep midnight-navy starry sky with a few crisp 4-pointed gold stars. Keep the streaks bold and wide enough to read cleanly at 120px wide and on color e-ink. NO mountains, NO trees, NO clouds. Keep the bottom-left corner dark midnight navy for white temperature text.

---

## Day / Night Color-Grading Recipe (Python + Pillow)

Each shared base image is downscaled to `480×360` (`Image.Resampling.LANCZOS`), then:
- **Day (`*-day.jpg`):** Brightness lift (`1.02` cloudy, `1.05` fog, `1.08` snow/rain, `1.12` mix, `1.15` storm) + `1.04` contrast.
- **Night (`*-night.jpg`):** Luminance below `keep_white_thresh` (`190` mix, `195` snow/rain, `210` storm, `240` fog, `245` cloudy) is mapped via `u = (lum / thresh) ** 1.45` into deep midnight navy `rgb(9 + 58u, 17 + 80u, 36 + 124u)`; bright pixels above `thresh` remain crisp ivory-blue-white `rgb(175 + 75t, 195 + 58t, 225 + 30t)`. For `storm-night.jpg`, warm gold pixels (`r - b > 35 and r > 120`) are preserved as bright antique gold.
