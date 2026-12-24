# Intent: Cotijuba MVP on web, Android and iPhone

- **Problem:** The boat screens are on `main`, but a visitor cannot reach them. The generated widget routes always render the "empty" placeholder, and the app never calls the API. No single build shows the visitor features working together on the three platforms.
- **Outcome:** One Cotijuba build where a visitor chooses a language and uses places, boats, tides and the moto-taxi directory, with recorded runs on web, an Android emulator and an iOS simulator.
- **Users:** Visitors to Cotijuba, and the owner, who judges the MVP from the recordings.
- **Constraints:** Free tiers only (D-08, D-16). No made-up data shown as real: the seed is synthetic and labelled. Schedule math stays on the server (SPEC section 9). No hardcoded strings (D-14). A widget left out of a profile stays out of its bundle (Phase 06).
- **Out of scope:** Map, offline snapshots, weather data, editor console, trails, guides, store release.
- **Open questions:** Where the public API is hosted, and signing for a physical iPhone. Both need the owner.
