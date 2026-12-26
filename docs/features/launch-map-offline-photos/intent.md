# Intent: map, offline use and photos for the launch

- **Problem:** the small launch on cotiju.app had places as text only. The owner: "We should have photos, map and offline copy at launch, else the app is too disinteresting" (2026-12-25). Signal on Cotijuba is weak, so a guide that needs it fails where it is used.
- **Outcome:** a visitor sees each place's photos, finds it on a map, and can still open all of that without signal.
- **Affected users and systems:** visitors on the website; the owner, who supplies the photos; `packages/map`, the places widget, `apps/app`, the site build in `tools/`.
- **Constraints:** website first (D-30, proposed). No new dependency. OpenFreeMap's terms: a visitor starts a download, at most 3,000 tiles and 50 MB, four requests at a time. Photos need the author's written permission and no recognizable person. Six locales (D-14).
- **Open questions:** the phone apps' map and offline copy wait for phone tests in January.
