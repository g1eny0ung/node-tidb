# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.1] - 2026-12-02

### Security

- Enabled `verifyIdentity: true` in `DEFAULT_TIDB_CLOUD_SSL` so `mysql2` verifies server certificate hostname identity when connecting to TiDB Cloud (`*.tidbcloud.com`).
- Hardened `.github/workflows/release.yml` by passing `inputs.tag` via environment variable (`INPUT_TAG`) with quoted shell expansion and `DIST_TAG` validation instead of inline script interpolation.

### Fixed

- Fixed `withReadEngine` and `withReplicaRead` skipping session variable restoration when `rowsAsArray: true` or `nestTables` is enabled, and ensured pooled connections are destroyed (`destroy()`) instead of released back into the pool if session restoration fails (propagating the restore error when the callback succeeds).
- Hardened `withTransaction` and `withStaleRead` to destroy pooled connections instead of releasing them when `rollback()` fails, and hardened `getTiDBVersion`, `getClusterInfo`, and `batchDml` to work safely under `rowsAsArray: true` and `nestTables`.
- Fixed TiDB 8.5+ `VECTOR` auto-decoding in `createVectorTypeCast` by detecting non-binary `LONG_BLOB` vector columns on the wire with safe non-vector fallback (plus an `autoDetect?: boolean` option, default `true`), and rejected empty vector elements in `parseVector`.
- Fixed `batchDml` with `dryRun: true | 'query'` fabricating `numberOfJobs` from sample row count and `'all succeeded'` status; dry-run calls now return a typed `BatchDmlDryRunResult` (`dryRun`, `numberOfJobs: null`, `jobStatus: 'dry run'`, `statements`, `rows`) via TypeScript overloads while keeping normal execution results unchanged.
- Fixed `formatStaleReadTimestamp` losing sub-second precision by switching relative `AS OF TIMESTAMP` expressions from `NOW()` to `NOW(6)`, and rejected sub-microsecond positive values that round to `0`.

### Changed

- Upgraded CI and Release workflow TiDB service images from `pingcap/tidb:latest` (`v7.5.1`) to `pingcap/tidb:v8.5.8` so TiDB Vector Search integration tests execute in CI and Release pipelines.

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

[Unreleased]: https://github.com/g1eny0ung/node-tidb/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/g1eny0ung/node-tidb/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/g1eny0ung/node-tidb/releases/tag/v1.0.0
