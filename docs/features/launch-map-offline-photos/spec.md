# Spec: map, offline use and photos for the launch

- **Intent:** [intent.md](intent.md)

## Requirements

1. **Map.** `/<locale>/widgets/places` shows every place of the list as a pin. A pin opens a card with the place's name, a button to its page and one that hands it to the phone's maps app. The visitor can't pan away from the island.
2. **Loaded when opened.** The map's code is about 300 KB compressed, so it is fetched when the screen opens.
3. **Never a dead end.** Where the map can't be drawn (no WebGL, a phone app, or its code didn't arrive), the same places are listed with the same two buttons. Where only the tiles fail, the pins stay and a line says so.
4. **The site's own worker file.** MapLibre looks for its worker beside its module, which a bundle doesn't have. `pnpm map:assets` copies it into the site before every export.
5. **Offline.** The guide's text saves itself after one visit. "Save for offline" adds the map and the photos, and only a press starts it.
6. **Photos.** At most two for each place, with author, terms and a description.

## Flags

- D-30 (e), as proposed in #200, promises a still picture of the island for visitors without signal. The saved copy of the real map takes its place, so (e) needs new wording once #200 is decided.
- The island's edges in `apps/app/src/data/map-area.ts` are an estimate.
