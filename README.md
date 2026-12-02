# node-tidb

[![Node.js CI](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml/badge.svg)](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml)

A TiDB driver for Node.js (22+), built on top of [`mysql2`](https://github.com/sidorares/node-mysql2).

> Currently WIP

## Features

- Promise-first API by default (callback API also available via `tidb/callback`)
- Defaults to TiDB port `4000`
- Supports `tidb://` and `mysql://` connection URIs
- Automatically enables TLS 1.2 for TiDB Cloud (`*.tidbcloud.com`) hosts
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
  typeCast: createVectorTypeCast({ format: 'array', columns: ['embedding'] }),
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
