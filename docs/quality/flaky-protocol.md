# Flaky-test protocol

Phase 05, PR 05-10. This protocol binds every agent and contributor. It needs
a recorded owner approval before merge
([phase-05.md:75](../../planning/src/phases/phase-05.md#L75)). Source rules:
[SPEC.md:131](../../SPEC.md#L131), [review.md:101](../../planning/review.md#L101).

## Rule

A flaky or failing test is never deleted, skipped, weakened or quarantined on
an agent's own authority. Each of those needs a recorded owner yes: an owner
comment or approval on the PR or issue, or an entry in
[planning/decisions.md](../../planning/decisions.md)
([APPROVAL-LIST.md:21](../security/APPROVAL-LIST.md#L21), item 12). Retries
are not a fix: fix the cause (timers, ordering, shared state, real network).
A failing or flaky test is never turned into `it.todo`. `it.todo` only names
work that has not been started.

## Quarantine

1. Open an issue for the flake. Label it `quarantine`. Record the failing
   output and the suspected cause.
2. Get the owner yes on that issue or PR and link it from the issue.
3. Mark the test in code with the convention below. The marker is the
   quarantine; the label alone is not enforced.
4. Fix and remove the skip within 7 days, or the run fails.

Marker, on the same line as the skip or the line above it:

```ts
// quarantine: #123 since 2026-12-02 until 2026-12-08
it.skip("flaky journey", () => {});
```

A quarantine lasts at most 7 calendar days, counting both the `since` and
the `until` date; `since` may not be in the future. All dates, and "today"
for the expiry, are UTC calendar dates (the
zone of CI): in America/Belem a quarantine ends at 21:00 local time on its
`until` date. The window is inclusive: the run still passes on the `until`
date and fails the next UTC day, so `since 2026-12-02 until 2026-12-08` spans
7 calendar days and is the longest allowed window. One marker guards exactly one skip. Extending a quarantine is a new owner yes and a new marker, not an
edited date alone.

## Expiry fails the run

`pnpm quarantine:check` ([tools/flaky-quarantine](../../tools/flaky-quarantine/quarantine.mjs))
scans every `*.test.*` and `*.spec.*` file. It runs inside `pnpm check`, so
the Fast gate runs it on every PR and push. It exits 1 on:

| Finding | Meaning |
| --- | --- |
| `expired` | `until` is before today |
| `malformed` | no `since`, window over 7 days, impossible date, `since` in the future, `until` before `since`, issue `#0`, or a comment starting `quarantine:` / `quarantine #` that does not fit the shape |
| `missing-issue` | marker without `#<issue>` |
| `unannotated` | any skip with no valid, unused marker: `skip`, `skipIf`, `runIf`, `fixme` (also after `.concurrent`, `.sequential`, `.serial`, `.each`), `xit`, `xdescribe`, `xtest`, and `ctx.skip()` inside a test |
| `focused` | `.only`, `fit`, `fdescribe`: always a finding, a marker never excuses it |
| `orphan` | marker that guards no skip |

The check proves the shape and the date. It cannot verify that the issue
exists or that the owner agreed; the PR reviewer checks both.

### What counts as a skip

`it.todo` is not a skip. It runs nothing, hides no failure and names
unstarted work: the two pending Phase 08 traps use it
([traps.md](traps.md)). It needs no marker. A failing or flaky test is never
turned into `it.todo`; `it.todo` only names work that has not been started.
Skip words inside comments, strings and template literals are ignored.

`.only` (and `fit`, `fdescribe`) is always a `focused` finding: it silently
drops the rest of a suite. A local focus must not be committed, and a
quarantine marker does not excuse it, because the owner yes is for a flake,
not for hiding other tests. The files are parsed with the TypeScript compiler,
so regex literals, JSX text and nested templates cannot hide a call.

## Real-device smoke list for RC

Maestro runs on Android, but only as a smoke flow on the weekly schedule and
manual dispatch
([native-e2e.yml](../../.github/workflows/native-e2e.yml)); it is not required
on pull requests, and the owner's threshold is at most 1 failure in 20 runs,
above which this quarantine protocol applies
([budgets.md](budgets.md#native-e2e)). iOS stays deferred. Before each release
candidate a person runs these on a real device and records the result in the
RC checklist:

1. The app opens to the first screen without a crash.
2. The destination renders (name, content and places list).
3. A place detail opens and shows its content.
4. The release candidate itself installs.
5. Portuguese, and one language switch.
6. A shared link opens the right place.
7. First launch offline, and recovery.
8. Slow connectivity.

Run them on a low-end Android phone. A check for a feature that does not exist
yet is marked not applicable, never passed.

Always manual at RC, per [review.md:101](../../planning/review.md#L101): GPS
accuracy, offline map packs, share sheets and WhatsApp previews, and
low-memory devices. The owner approved this list on 2026-12-17 ([#52 comment](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989)): "I approve the three checks, on a low-end Android phone, plus: install the release candidate itself, Portuguese and one language switch, a shared link that opens the right place, first launch offline and recovery, and slow connectivity. Checks for features that do not exist yet are marked not applicable, never passed." Items 4 to 8 and the device and not-applicable rules above are the owner's additions from that comment.
