# meld

`/trials/meld/` makes abstract pictures in the browser from photographs, as references to paint from. It ports the ideas of Meld, Alex's Mac app, to WebGL2. It shares no code with the app and has no dependencies or build step.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page, its styles and the controls |
| `meld-recipe.js` | Turns a seed, the settings and the list of photographs into a recipe. It reads no pixels, so it also runs in node |
| `meld-draw.js` | Draws a recipe with WebGL2 |
| `meld.js` | Loads photographs, handles presses, drags, keys, the address, saving and the visitor's own photographs |
| `photos.js` | Size, four main colours and a 16 by 16 grid of values for each album photograph. `scripts/meld/analyse-photos.mjs` writes it |
| `still.jpg` | The opening picture, made earlier. It shows when the browser has no JavaScript or no WebGL2, or when the shaders fail to build, and it is the social image |

## What comes from the app

- Every photograph is a turned crop that fills the picture and is often strongly zoomed. A zoomed crop tries several points of the photograph and keeps the one with the clearest lights and darks.
- Colours come from the photographs: four main colours each, found the same way as in the app.
- Six families give the base geometry: flow, vortex, blocks, slits, mosaic and halftone. Slits, mosaic cells and the halftone tone follow the app's kernels line by line.
- A picture adds stages from four groups: geometry (mirror, stretch), layering (double exposure, fade, echo, blend), colour (gradient map, borrowed colours, value bands, hue shift) and surface (motion blur, zoom blur, grain). The odds are the app's.
- The budget is the app's: at most two strong stages and a weight of three. Six pictures in a row hold every family once, at least one quiet picture with a single stage, and no plan twice.
- Strength does what the app's Distortion slider does, and at 0 it leaves the layered crops.

## What differs, and why

- A picture is composed in a square whose side is the long edge of the screen, and a screen shows the middle of it. A link therefore shows the same picture on a phone and on a desk, cropped to each, and resizing the window never recomposes.
- The album photographs are 640 pixels wide, so zooms stop at 3.3 times, where the app allows 4 times of a 2400-pixel copy. Photographs are enlarged with a smooth cubic filter, and every picture gets a little grain.
- Most of the album is black and white. A picture made only of such photographs borrows the colours of one that has some, and is printed in two inks seven times in ten when the budget has room. The inks follow the app's halftone inks: the strongest colour, or that colour mixed towards blue or green.
- Blocks and halftone take the photograph with the clearest values as their base, as slits do in the app.
- A crop that is mostly black or still flat after its tries gets up to six more tries.
- Blocks need darks, lights and something between. A crop whose blocks fall into fewer than three groups of values is refused while another try is left. The groups are counted in the whole square, in the band a wide screen shows and in the band a tall one shows, and again after a stretch. A part that is more than half black is refused too. About one blocks picture in thirty still ends with a refused crop, and a second layer or a mirror can still darken a crop that passed.
- A mosaic on a black and white base always takes ink. It gets two inks where the budget has room and a tint of two inks where it has none, and a blur gives way to make room.
- Rings, the vortex texture, swell and fade like ripples. With the app's hard edges they read as a fault on a full screen.
- One album photograph is all soft pale folds, which read as bare skin once they are toned warm. `photos.js` marks it `cool`. A picture with it reads its photographs in black and white and prints in blue or green ink, or stays grey.
- A hue shift does nothing to greys, so a black and white picture takes a tint of borrowed colours in its place.
- The page measures the mean and the spread of values in a small copy of each picture. It lightens the middle values of a dark picture, and raises the contrast of a flat one up to 2.5 times. It measures the whole square, not the part a screen shows, so a link looks the same on a wide and a tall screen. Where the lift would push a strong colour to a pure one, such as an orange to signal red, only the colour's value is lifted, and no lifted colour ends more than nine tenths saturated.
- Detail and Tiles, the app's other two styles, are left out.
- A drag pulls the picture like a rubber sheet around the pressed point. The app moves the centre of a twist instead.

## How it draws

Core Image runs a chain of filters over a finished composite. Here every screen pixel walks that chain backwards to find where in the photographs it comes from, so strips, cells, blocks and dots stay sharp at any size.

1. A copy of the whole square, 640 pixels a side, with smaller copies of itself, feeds the stages that need surroundings: blur, value bands, the halftone tone and the measurement of dark and flat pictures.
2. A blur of that copy, when the recipe has one.
3. The picture. While a slider or a drag moves, this pass may draw fewer pixels, down to half, and draws all of them again when the movement stops. Screens below two device pixels per point get four samples per pixel at rest.
4. A last pass shows the picture and fades from the one before. A third frame holds a fade that the next picture cuts short, so that picture fades in from what was on screen. A frame that comes late moves the fade on by two frames' worth at most.

The device pixel ratio is capped at 2 and the picture at 6 million pixels. Saving draws the picture again 2400 pixels long.

## The address

`#n=1042&f=vortex&a=25&c=2&s=120&b=0.1,-0.2,0.3,0.05` holds the seed, the family, the size of the album, the colour, the strength and the bend, and leaves out what is at its default.

`a` is how many photographs, from the start of `photos.js`, the picture draws from. A link without it means the first 22, the album on the day the page went up. A press makes its picture from the whole album and writes `a` once the album has grown. Photographs added to the end of `photos.js` therefore leave every earlier link as it was. Never reorder or remove one, because `c` counts on the order too. `c` is `values` or the place of a colourful photograph in that list.

Links only rebuild pictures made from the album, and the page shows no address for a visitor's own photographs. A link opened while own photographs are in use goes back to the album.

A visitor's photographs are read in the page, reduced to 1280 pixels and kept in memory. Nothing is sent anywhere.

## Checks

```sh
node --test scripts/test-meld.cjs
```

The test covers the same address giving the same recipe, links that stay the same when photographs are added to the album, full-bleed layers at every strength, the stage budget, the six-in-a-row rules, inked mosaics, the groups of values in blocks, broken addresses and the page's links into the site. It pins the recipes of four addresses, so a change to the generator that would alter shared links fails until the digests are replaced on purpose.

```sh
node scripts/meld/check-page.mjs
```

This drives the page in a headless Chrome at 1440 by 900, 390 by 844 and 844 by 390: presses, drags, keys, touch, the controls, links, saving, a visitor's own photographs, the three fallbacks and the panel's contrast. It needs a Chrome with a GPU, which `scripts/meld/browser.mjs` finds in Playwright's cache or takes from `MELD_CHROME`. Give it a folder to keep its screenshots.

`scripts/meld/sheet.html` draws many seeds on one sheet, for example `scripts/meld/sheet.html?from=0&count=36`. Look at one after any change to the generator, because weak pictures show there first. `&lift=0` draws the pictures without the lift. `scripts/meld/shoot.mjs` saves a sheet, the page or `still.jpg` as a file:

```sh
node scripts/meld/shoot.mjs sheet sheet.png "from=0&count=36"
node scripts/meld/shoot.mjs still trials/meld/still.jpg 3
```

The page opens on one picture, `OPENER` in `meld.js`. `still.jpg` is that picture, so make it again when the opener or the generator changes.

## Contrast

Every text in the panel stands at 4.5 to 1 or more against the panel, on black and over a white picture. To get there this page draws the shared `.group` headings at full opacity and fills the chosen choice with the accent, set in black. The shared style in `trials/_shared/trial.css` is unchanged, so the other trials keep headings at 2.7 to 1.

After adding album photographs, run `node scripts/meld/analyse-photos.mjs` on a Mac. Its list names every album photograph without a recognisable person.
