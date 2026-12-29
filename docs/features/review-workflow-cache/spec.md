# Spec: RevEngine GHA cache export gating

## Requirements
1. Top-level `permissions` in `.github/workflows/review.yml` stays `{ contents: "read", "pull-requests": "write" }` (no `actions: write`).
2. Step `"Build RevEngine image with Claude Code"` keeps `with.cache-from` using `type=gha` scoped to `REV_ENGINE_SHA` and `CLAUDE_CODE_VERSION`.
3. Step `"Build RevEngine image with Claude Code"` must not export cache unconditionally on `issue_comment`. Its `with.cache-to` is set only when `github.event_name == 'workflow_dispatch'` and includes `ignore-error=true` so a cache write error never aborts a review.

## Design
Replace line 176 of `.github/workflows/review.yml`:

```yaml
cache-to: ${{ github.event_name == 'workflow_dispatch' && format('type=gha,mode=max,ignore-error=true,scope=rev-engine-{0}-claude-{1}', env.REV_ENGINE_SHA, env.CLAUDE_CODE_VERSION) || '' }}
```

When `github.event_name` is `issue_comment`, `cache-to` evaluates to `""`, so `docker/build-push-action` performs no cache export while still reading from `cache-from`. When `github.event_name` is `workflow_dispatch`, it exports cache with `ignore-error=true`.
