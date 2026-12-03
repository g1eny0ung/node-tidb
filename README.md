# node-tidb

[![Node.js CI](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml/badge.svg)](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/tidb.svg)](https://www.npmjs.com/package/tidb)

A TiDB driver for Node.js (22+), built on top of [`mysql2`](https://github.com/sidorares/node-mysql2).

## Features

- Promise-first API by default (callback API also available via `tidb/callback`)
- Defaults to TiDB port `4000`
- Supports `tidb://` and `mysql://` connection URIs
- Automatically enables TLS 1.2 for TiDB Cloud (`*.tidbcloud.com`) hosts
- Transactions with automatic retry on TiDB conflict/deadlock/schema-change errors (`withTransaction`)
- Stale Read (`AS OF TIMESTAMP`) transactions (`withStaleRead`)
- Scoped HTAP read-engine (`tikv` / `tiflash` / `tidb`) and replica-read routing (`withReadEngine`, `withReplicaRead`)
- Typed TiDB session variables (`setTiDBSessionVariables`) and cluster diagnostics (`getTiDBVersion`, `getClusterInfo`)
- TiDB Vector Search helpers (`formatVector`, `parseVector`, `createVectorTypeCast`, `vectorDistanceFunction`)
- Non-transactional Batch DML (`batchDml`, `buildBatchDmlSql`) for large `DELETE` / `UPDATE` / `INSERT` workloads

## Installation

```bash
pnpm add tidb
```

## Usage

### Promise API (default)

```ts
import { createConnection } from 'tidb'

const conn = await createConnection({
  host: '127.0.0.1',
  user: 'root',
})

const [rows] = await conn.query('SELECT tidb_version() AS version')
console.log(rows)

await conn.end()
```

### TiDB Cloud

```ts
import { createConnection } from 'tidb'

// Port 4000 and TLS 1.2 are configured automatically for *.tidbcloud.com
const conn = await createConnection(
  'tidb://<user>:<password>@gateway01.us-west-2.prod.aws.tidbcloud.com/<database>',
)
```

### Callback API

```ts
import { createConnection } from 'tidb/callback'

const conn = createConnection({
  host: '127.0.0.1',
  user: 'root',
})

conn.query('SELECT tidb_version()', (err, results) => {
  if (err) throw err
  console.log(results)
  conn.end()
})
```

### Transactions with Automatic Retry

`withTransaction` supports TiDB `optimistic` / `pessimistic` modes and automatically retries retryable TiDB/MySQL errors (`1205`, `1213`, `8002`, `8005`, `8022`, `8028`, `9007`) with exponential backoff. Works with both `Connection` and `Pool`.

```ts
import { createPool, withTransaction } from 'tidb'

const pool = createPool({ host: '127.0.0.1', user: 'root', database: 'test' })

await withTransaction(
  pool,
  async (tx) => {
    await tx.query('UPDATE accounts SET balance = balance - 100 WHERE id = ?', [1])
    await tx.query('UPDATE accounts SET balance = balance + 100 WHERE id = ?', [2])
  },
  { mode: 'optimistic', retries: 3 },
)
```

### Stale Read

`withStaleRead` runs a read-only transaction using TiDB's `AS OF TIMESTAMP` snapshot read:

```ts
import { withStaleRead } from 'tidb'

// Relative staleness duration ('5s', '500ms', '2m', '1h', or seconds as number)
const rows = await withStaleRead(pool, { staleness: '5s' }, async (tx) => {
  const [result] = await tx.query('SELECT * FROM orders LIMIT 10')
  return result
})

// Exact timestamp (Date or TiDB timestamp string)
await withStaleRead(pool, { asOf: new Date('2026-12-01T00:00:00Z') }, async (tx) => {
  return tx.query('SELECT COUNT(*) FROM orders')
})
```

### HTAP Read Engine & Replica Read Routing

Temporarily route queries to TiKV or TiFlash (`withReadEngine`) or configure Follower/Closest-Replica reads (`withReplicaRead`), automatically restoring the previous session setting afterward.

> **Note:** When passing a `Connection`, it must be used exclusively for the duration of the helper call (do not run concurrent `withReadEngine` / `withReplicaRead` calls on the same `Connection`). Pass a `Pool` for concurrent workloads.

```ts
import { withReadEngine, withReplicaRead } from 'tidb'

// Route analytical queries to TiFlash
const stats = await withReadEngine(pool, ['tiflash', 'tidb'], async (tx) => {
  const [rows] = await tx.query('SELECT region, SUM(amount) FROM orders GROUP BY region')
  return rows
})

// Read from closest replicas
const latest = await withReplicaRead(pool, 'closest-replicas', async (tx) => {
  const [rows] = await tx.query('SELECT * FROM products LIMIT 20')
  return rows
})
```

### Typed TiDB Session Variables

Pass an individual `Connection` (or a `PoolConnection` borrowed via `pool.getConnection()`), not a `Pool`:

```ts
import { setTiDBSessionVariables } from 'tidb'

await setTiDBSessionVariables(conn, {
  tidb_txn_mode: 'optimistic',
  tidb_mem_quota_query: 1024 * 1024 * 1024,
  max_execution_time: 10000,
})
```

### Cluster & Version Diagnostics

```ts
import { getClusterInfo, getTiDBVersion } from 'tidb'

const version = await getTiDBVersion(conn)
console.log(version.releaseVersion, version.edition)

const nodes = await getClusterInfo(conn)
console.log(nodes)
```

### Vector Search

Encode `number[]` / `Float32Array` values into TiDB `VECTOR` literals and automatically decode `VECTOR` columns with `createVectorTypeCast`:

```ts
import {
  createConnection,
  createVectorTypeCast,
  formatVector,
  vectorDistanceFunction,
} from 'tidb'

const conn = await createConnection({
  host: '127.0.0.1',
  user: 'root',
  database: 'test',
  typeCast: createVectorTypeCast(),
})

await conn.query('INSERT INTO docs (id, embedding) VALUES (?, ?)', [
  1,
  formatVector([0.1, 0.2, 0.3]),
])

const dist = vectorDistanceFunction('cosine')
const [rows] = await conn.query(
  `SELECT id, embedding, ${dist}(embedding, ?) AS score FROM docs ORDER BY score ASC LIMIT 5`,
  [formatVector([0.1, 0.2, 0.25])],
)
```

### Non-Transactional Batch DML

Use `batchDml` to run TiDB `BATCH [ON <col>] LIMIT <n>` statements without hitting single-transaction size limits:

```ts
import { batchDml } from 'tidb'

const result = await batchDml(
  conn,
  'DELETE FROM audit_logs WHERE created_at < ?',
  ['2026-01-01'],
  { on: 'id', limit: 1000 },
)

console.log(result.numberOfJobs, result.jobStatus)
```

## License

MIT.
