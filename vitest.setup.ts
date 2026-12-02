/**
 * Workspace test setup: pin the host timezone to UTC, the zone of CI runners
 * and of the server that runs schedule and tide math (SPEC.md §9). A test
 * that forgets an explicit zone is then deterministic on every machine, and
 * code that wrongly relies on the host's local date gets a UTC host, the
 * one it will meet in production, instead of a Belem host that would hide
 * the 21:00-local rollover bug (legacy #62).
 *
 * Helpers in `@guia-la/testing` never read the host zone: they compute
 * `America/Belem` through `Intl`, and a test proves that under
 * `Asia/Tokyo` in a child process.
 */
process.env.TZ = "UTC";
