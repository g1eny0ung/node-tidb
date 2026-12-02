# node-tidb

[![Node.js CI](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml/badge.svg)](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml)

A TiDB driver for Node.js (22+), built on top of [`mysql2`](https://github.com/sidorares/node-mysql2).

> Currently WIP

## Features

- Promise-first API by default (callback API also available via `tidb/callback`)
- Defaults to TiDB port `4000`
- Supports `tidb://` and `mysql://` connection URIs
- Automatically enables TLS 1.2 for TiDB Cloud (`*.tidbcloud.com`) hosts
- Scoped HTAP read-engine (`tikv` / `tiflash` / `tidb`) and replica-read routing (`withReadEngine`, `withReplicaRead`)
- Typed TiDB session variables (`setTiDBSessionVariables`) and cluster diagnostics (`getTiDBVersion`, `getClusterInfo`)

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

### HTAP Read Engine & Replica Read Routing

Temporarily route queries to TiKV or TiFlash (`withReadEngine`) or configure Follower/Closest-Replica reads (`withReplicaRead`), automatically restoring the previous session setting afterward:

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

## License

MIT.
