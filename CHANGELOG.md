# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-02

### Added

- Promise-first entry point (`tidb`) powered by `mysql2/promise`, alongside callback entry point (`tidb/callback`).
- Default TiDB port `4000` when neither `port` nor `socketPath` is specified.
- Support for `tidb://` and `mysql://` connection URIs via `normalizeConfig`.
- Automatic TLS 1.2 configuration for TiDB Cloud (`*.tidbcloud.com`) hosts.
- `withTransaction` helper supporting TiDB `optimistic` / `pessimistic` modes and exponential-backoff retries on retryable conflict/deadlock/schema-change errors.
- `withStaleRead` helper and `formatStaleReadTimestamp` for TiDB `START TRANSACTION READ ONLY AS OF TIMESTAMP ...` stale reads.
- `withReadEngine` and `withReplicaRead` helpers for scoped TiDB HTAP read-engine (`tikv`/`tiflash`/`tidb`) and replica-read routing.
- `setTiDBSessionVariables` helper for typed TiDB session variable configuration.
- `getTiDBVersion`, `parseTiDBVersion`, and `getClusterInfo` diagnostic helpers.
- TiDB Vector Search helpers (`formatVector`, `parseVector`, `parseVectorFloat32`, `vectorDistanceFunction`, `createVectorTypeCast`).
- Non-transactional Batch DML helper (`batchDml` and `buildBatchDmlSql`) for TiDB `BATCH [ON <col>] LIMIT <n>` statements.
- GitHub Actions release workflow for automated npm publishing (OIDC Trusted Publishing) and GitHub Releases.

### Changed

- **Breaking:** Migrated underlying driver from `mysql` to `mysql2` and switched the default entry point to Promise-first (`tidb/callback` provides the callback API).
- **Breaking:** Raised minimum supported Node.js version to `>=22.0.0`.
- Replaced `vite` build setup with `tsdown` for ESM/CJS bundles and TypeScript declarations.
- Updated CI to use `pingcap/tidb:latest` Docker service, Node.js `22.x` / `24.x`, and `pnpm` 12.

[Unreleased]: https://github.com/g1eny0ung/node-tidb/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/g1eny0ung/node-tidb/releases/tag/v1.0.0
