# ADR-0032. Small public launch on cotiju.app

- **Decision register:** D-30
- **Status:** proposed
- **Date:** 2026-12-25
- **Deciders:** owner
- **Phase gate:** 09/10
- **Reversal cost:** low before the domain change; medium after it
- **Related:** [decision register, D-30](../../planning/decisions.md); [ADR-0002](ADR-0002-d01-names-identifiers.md); [ADR-0004](ADR-0004-d03-web-rendering-seo.md); [ADR-0005](ADR-0005-d04-backend.md); [ADR-0009](ADR-0009-d08-ci-build-budget.md); [approval list](../security/APPROVAL-LIST.md)

## Context

The owner wants people on Cotijuba using the guide as soon as possible, on `cotiju.app` first, starting small and with checked information only. The roadmap puts a public site after the Phase 09 pilot and the Phase 10 release steps, and those wait on editor sign-in, storage and a legacy import that a small launch does not need.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Wait for Phases 09 and 10 | Every planned gate runs first | Visitors wait for features the first version does not use | None |
| Small launch, site and API in one Worker | One address and one deploy; the API needs no CORS; no payment details for Access or R2 | The combined setup is untested here; content changes need a new load by the owner | A workerd run of the combined Worker, and CPU time measured online |
| Small launch, API on its own address | Site and API deploy separately | The API sends no CORS headers, so browsers cannot read it from another origin without a change | CORS review |

## Decision

(a) A small public website for Cotijuba goes live on `cotiju.app` before the Phase 09 pilot and the Phase 10 release steps are complete. The gates of those phases stay as they are for the full release.

(b) One Cloudflare Worker serves the static site and the public API on the same origin, with one D1 database behind it: one for testing and one live. It runs on the free plan (D-08).

(c) The launch has no editor sign-in, R2 storage, photos, map or offline copy. Content is loaded from a checked list, not through the editor console.

(d) Only newly checked content goes live. Every row carries its source, source link, check date and license. No legacy Cotiju content is used, and tides stay unavailable until a table is cleared for publication.

(e) Before go-live: the site works at a temporary address with the owner's go, a privacy page and a public correction contact are up, going back to the previous version has been rehearsed, and a check reports when the site is down.

Creating cloud resources, both setup runs, loading live data, the domain change and going live still need the owner each time (approval-list items 1, 6 and 11), and so does any spending (item 5). This record approves none of them. It does not cover the content license (D-11), D-07, D-28, store releases, or publishing a person's phone number.

## Evidence

None yet. Nothing in this record is built or deployed. Not checked: who registers `cotiju.app`, where it points now, and whether the free plan's 10 ms of CPU per request is enough for the API.

## Consequences

The old site stops showing at `cotiju.app` when the domain changes. Content updates go through the owner until the editor console works. The 24-month audit cleanup (D-17) is still required before real editors use the system. The Phase 09 pilot and the Phase 10 exit gates remain open after this launch.
