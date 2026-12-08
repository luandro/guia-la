# 20. Accepted Access auth risks

- **Decision register:** D-18
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** low; shorter sessions and a shorter JWKS cache are configuration
- **Related:** [decision register](../../planning/decisions.md); D-09 (editor authentication); D-17 (audit retention)

## Context

Cloudflare Access issues the editor JWT. The verifier checks the signature, issuer, audience and expiry, but some properties of the token are not checked, and verification keys are cached.

## Options considered

The register records no alternatives. The owner chose to accept the risks and shorten the session.

## Decision

Accept these risks:

- An Access JWT can be replayed until its `exp`. `iat` is not checked, and `nbf` is checked only when present ([access-jwt.ts:113-119](../../apps/api/src/auth/access-jwt.ts#L113)).
- The JWKS is cached for 5 minutes, and a keyset past that TTL is still served for up to 1 hour when refetches fail ([jwks.ts:81,84,289](../../apps/api/src/auth/jwks.ts#L81)).

Mitigation: the Access application session duration is set to 8 hours (owner to-do in [docs/human-todo.md](../../docs/human-todo.md)), which shortens the replay window.

## Evidence

The cited lines in `access-jwt.ts` and `jwks.ts`; the owner decision of 2026-12-08.

## Consequences

A stolen token is usable until it expires, within an 8-hour session at most. A key rotation can take up to the cache TTL plus the stale grace to be seen when the certs endpoint is unreachable.
