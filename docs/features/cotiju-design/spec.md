# Spec: the cotiju.app design

- **Intent:** [intent.md](intent.md)

## Requirements

1. **Theme.** Six more color roles (`soft`, `highlight`, `onHighlight`, `next`,
   `bar`, `onBar`) in every preset, held to the AA floor. A preset may name a web font.
   Cotijuba's is Manrope (OFL), a file of the site, so no font service hears of
   a visit. Phones keep their system font.
2. **Bottom bar (#218).** Today, Places, Boats, Moto-taxi, under every page that
   has a language. It has its own room, so it covers nothing. A link is left out
   where the destination doesn't have that page.
3. **Home (#219), `/<locale>`.** The drawn map with a few beaches on it, the
   next boat each way, the rest of the day on the river, and places to start.
   The language picker stays at `/`.
4. **Only what was published.** The strip marks the highs and lows of the tide
   table and draws nothing between them. The station is named, with "not for
   navigation". A boat too close to the last named one shows no time.
5. **Failure.** Boats that don't load say so and offer to try again; the tide is
   an extra there and is left out in silence, as its own page explains it.
6. **Drawn map.** Our own drawing, from the coastline and main roads of
   OpenStreetMap, with its credit. It knows the coordinates of its edges, so a
   pin is the place's own position. At 22 KB it is part of the offline copy that
   a first visit saves.
7. **Drawings instead of missing photos.** A place without a photo shows the
   drawing of its kind.

8. **Boats (#226).** The next boat, large, the island's own first, with the
   next one back. Then a switch of routes, named by where the boat leaves, and
   the open route's day: the boats that have left folded into one line, the next
   one marked, the last one named. The week is behind its own tab. Operator,
   days, validity, changes, source and checked date stay on the page.
   On the website a keyboard moves along both switches with the arrows and opens
   with Enter or space, and a screen reader hears which part of the page each tab
   shows. In the phone apps the system moves the focus between the tabs.
9. **Tides (#227).** The next high or low, large, with the time left and its
   height, then the day's list, where the table holds, and its credit. "Rising
   until" and "falling until" follow from the turn itself; no height between
   two turns is given or drawn.
10. **A page left open.** The time left stays current. A boat moves to the ones
    that have left at its own instant. Every read runs again when the
    destination's day changes, and the next boats also when the list runs out.
    The API still decides which day a boat belongs to.
    When neither the next boat nor the timetables load, the boats page says so
    once, and one button tries both again.

11. **Places (#220, #221).** Kinds include `beach`, `restaurant`, `stay`,
    `waterfall`, `trail`, `culture`, `attraction` and `service` (a fixed place
    such as a health post or the pier, separate from the moto-taxi drivers under
    D-31). Every kind has one icon and one color (never color alone) shared
    across the home tiles, list chips and cards, place page badge and maps,
    and each of the three new kinds has its own drawing when a place has no
    photo. Home shows one tile for each kind that has at least one place, and
    the tile opens the list filtered by `?kind=`. The list and the map are two
    views with their own addresses, under one top: the title, the switch, and
    the kinds that have a place. The kind is in the address (`?kind=`), so both
    views and any link share it. The search reads names, short texts and kinds,
    without accents, on the page itself. The exported page holds every place as
    a link.
12. **Place page (#222, #223, #224).** The photos, or the drawing of its kind,
    then its kind badge and name, followed by sections shown only when they have
    content in this order: about, how to get there, what it offers (from a fixed
    list of ids in six languages), and tips. Missing translations for how to get
    there and tips fall back to the default locale with the "showing original"
    label. Then "See on the map", the way to a maps app, its spot on the drawn
    island, the two nearest places, and the check date with its source. Two
    photos sit side by side and swipe.
13. **Still map (D-30 e).** When none of the street map can be drawn, the drawn
    island takes its place, with a dot for each place on it, the list under it,
    and a button to try again. The same happens when the map's code can't come,
    or when nothing of the map is there after eight seconds. It is one of the app's own files, so the first
    visit saves it. One missing tile doesn't take a drawn map away.
14. **Moto-taxi (D-31).** One card for each driver, a person and not a
    stand: no position, no pin and no page as a place. A card shows the name, the
    vehicle, a call button, and a WhatsApp button only when the driver uses it
    and the number has its country's code. Days and hours, where they go, the
    starting price and how to pay show only when the driver gave them. The
    filter shows only when there are both kinds of vehicle. A driver who wants to
    be listed writes to the guide's address, when it has one.
15. **A yes on file.** The private content file can't hold a driver without the
    day of the yes. The consent itself never reaches the database or the API.

## i18n

New `nav` and `home` strings in all six catalogs, `offers` labels and place
section headings in all six catalogs, and strings for the boats, tides and
moto-taxi pages in those widgets' own catalogs. The Transport page is now "Boats".

## Differences from the drawings

- The tide is not a curve (requirement 4).
- The boats page has no fares tab until fares are checked (#226 keeps the
  question), and the tides page has no list of coming days, because the API gives
  today's table.
- The weather card waits for a source (#228).
- The page background keeps its earlier warm white. The splash screen in
  `app.config.ts` must match it, and changing that file starts store builds.

- A place page has no heart to save a place yet (#232).
- The list's first card is large and the others are strips. The drawing let any
  strip open in place; here every card is the link to its page.
- The map has no "where I am" yet (#225), and a photo doesn't open large (#223).

- Every price is in reais, as every destination so far is in Brazil.

## Known limits

- Public v1 place list and detail requests include the optional fields only
  with `?details=1`. Older clients reject extra fields in the response.
- Place details (`offers`, `howToGetThere`, `tips`) change in the content file,
  with a new launch. The admin API doesn't read or write them yet, and an edit
  there leaves them as they are.
- A driver's details change in the content file, with a new launch. The admin
  API doesn't read or write them yet, and an edit there leaves them as they are.
- The search stays in the list. Only the kind goes along to the map.

- The API lists 20 departures at most, both ways together. If 20 boats left one
  way before the next one the other way, home would leave that way out until
  it asks again. The real timetable alternates, about 11 each way a day.
- What is next and how long is left are counted from the API's own time
  (SPEC.md 9), read fresh when a page opens. The phone only counts how long ago
  that was. When its clock is changed or it slept, the page asks for the time and
  the boats again. While the
  API's time is unknown, the times show and nothing is counted. One thing still
  goes by the phone then: a saved tide table is not shown past its own day.
- On a wide screen the links stay in the bottom bar. #218 also asks for them at
  the top there; that comes with the wide-screen layout, and #218 stays open.
