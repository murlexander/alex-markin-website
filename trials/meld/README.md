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
| `still.jpg` | One picture made earlier, shown when the browser has no WebGL2 or no JavaScript, and used as the social image |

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
- Most of the album is black and white. A picture made only of such photographs borrows the colours of one that has some, and is printed in two inks about half the time when the budget has room. The inks follow the app's halftone inks: the strongest colour, or that colour mixed towards blue or green.
- Blocks and halftone take the photograph with the clearest values as their base, as slits do in the app.
- A crop that is mostly black or still flat after its tries gets up to six more tries.
- A hue shift does nothing to greys, so a black and white picture takes a tint of borrowed colours in its place.
- The page measures the mean and the spread of values in a small copy of each picture. It lightens the middle values of a dark picture, and raises the contrast of a flat one up to 2.5 times.
- Detail and Tiles, the app's other two styles, are left out.
- A drag pulls the picture like a rubber sheet around the pressed point. The app moves the centre of a twist instead.

## How it draws

Core Image runs a chain of filters over a finished composite. Here every screen pixel walks that chain backwards to find where in the photographs it comes from, so strips, cells, blocks and dots stay sharp at any size.

1. A copy 640 pixels long, with smaller copies of itself, feeds the stages that need surroundings: blur, value bands, the halftone tone and the measurement of flat pictures.
2. A blur of that copy, when the recipe has one.
3. The picture. While a slider or a drag moves, this pass may draw fewer pixels, down to half, and draws all of them again when the movement stops. Screens below two device pixels per point get four samples per pixel at rest.
4. A last pass shows the picture and fades from the one before.

The device pixel ratio is capped at 2 and the picture at 6 million pixels. Saving draws the picture again 2400 pixels long.

## The address

`#n=1042&f=vortex&c=2&s=120&b=0.1,-0.2,0.3,0.05` holds the seed, the family, the colour, the strength and the bend, and leaves out what is at its default. `c` is `values` or the place of a colourful photograph in `photos.js`, so add photographs to the end of that list. Links only rebuild pictures made from the album, and the page shows no address for a visitor's own photographs.

A visitor's photographs are read in the page, reduced to 1280 pixels and kept in memory. Nothing is sent anywhere.

## Checks

```sh
node --test scripts/test-meld.cjs
```

The test covers the same address giving the same recipe, full-bleed layers at every strength, the stage budget, the six-in-a-row rules, broken addresses and the page's links into the site. It pins the recipes of four addresses, so a change to the generator that would alter shared links fails until the digests are replaced on purpose.

`scripts/meld/sheet.html` draws many seeds on one sheet, for example `scripts/meld/sheet.html?from=0&count=36`. Look at one after any change to the generator, because weak pictures show there first.

After adding album photographs, run `node scripts/meld/analyse-photos.mjs` on a Mac. Its list names every album photograph without a recognisable person.
