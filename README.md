# Patch-Atlas Finite-Field / Rational-Trig Prototype

A standalone browser prototype based on `finite_field_rational_trig_game_plan.md`, redesigned around a patch-atlas roguelike model.

## Run

Open `index.html` in a browser, or serve the folder with any static file server.

```sh
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Controls

- Use the arrow keys to move in the player-local screen frame.
- Click **Focus controls** if the canvas is not receiving keyboard input.
- Change patch width, patch height, seed, view radius, topology, world features, motion model, or prime, then click **Regenerate world**.
- `View radius` is a real visibility ball / fog-of-war radius.
- In momentum modes, arrow keys add integer velocity and the selected transport rule advances the player.
- In momentum modes, motion also advances automatically four times per second while velocity is nonzero.
- Press `Space` or `.` to manually coast and `Escape` to clear velocity.

## Implemented design ideas

- Player-centered local Euclidean frame.
- Lazy patch generation with local flat tile coordinates.
- Atlas transition functions for position `φ` and momentum `Dφ`.
- Invisible seams: visible neighboring patch cells are transported into the player frame before rendering.
- Persistent colored player trails across all visited patches.
- Corner overview map showing a relaxed patch graph with the current patch blinking.
- Patch-atlas topology modules for plane, torus, cube-sphere, Möbius strip, Klein bottle, genus-2 approximation, and hyperbolic patch tree.
- Visibility ball separated from patch size and screen size.
- Conics, polygons, and finite-field residue patterns generated as world terrain features rather than overlays.
- Rational conic features for ellipse, parabola, and hyperbola using integer inequalities.
- Rational polygon features for triangle and hexagon using half-plane / axial integer tests.
- Symplectic-style motion: seam crossings rotate the patch frame with `Dφ` while player-local momentum and facing remain stable.

## Current simplifications

- Visibility is a quadrance ball in the player's tangent frame, not full geodesic ray casting with occlusion.
- Sphere transitions use a cube-atlas approximation.
- Genus-2 and hyperbolic modules are playable topology sketches rather than mathematically complete surface models.
