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

The register records no alternatives. The owner chose to accept the risks and intends to shorten the session.

## Decision

Accept these risks:

- An Access JWT can be replayed until its `exp`, plus the verifier's 60 s clock skew ([access-jwt.ts:22](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/access-jwt.ts#L22), [access-jwt.ts:115](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/access-jwt.ts#L115)). `iat` is not checked, and `nbf` is checked only when present ([access-jwt.ts:113-119](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/access-jwt.ts#L113)).
- The JWKS is cached for 5 minutes, and a keyset past that TTL is still served for up to 1 hour when refetches fail ([jwks.ts:81,84,289](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/jwks.ts#L81)).

Mitigation: the Access application session duration is intended to be 8 hours (an owner to-do; not set yet), which would shorten the replay window.

## Evidence

The cited lines in `access-jwt.ts` and `jwks.ts`; the owner decision of 2026-12-08.

## Consequences

A stolen token is usable until `exp` + 60 s; the intended 8-hour session would cap that at about 8 hours once it is configured. A key rotation can take up to the cache TTL plus the stale grace to be seen when the certs endpoint is unreachable.
