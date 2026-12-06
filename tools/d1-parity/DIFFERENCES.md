# D1 parity differences

Where real workerd D1 (miniflare) and the node:sqlite stand-in disagree on a
shared case. Empty means none found.

Run on 2026-12-06 with miniflare 4.20260730.0 (workerd 1.20260730.1): all 7
cases pass on both. No differences recorded. The stand-in was not changed.

Limits not covered by a case yet (stand-in only, checked against the D1 limits
page, not against workerd): 100 bound parameters, 100,000-byte statements and
the per-invocation query count. `meta.rows_read` is a lower bound on the
stand-in.
