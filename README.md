# node-tidb

[![Node.js CI](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml/badge.svg)](https://github.com/g1eny0ung/node-tidb/actions/workflows/ci.yml)

A TiDB driver for Node.js (22+), built on top of [`mysql2`](https://github.com/sidorares/node-mysql2).

> Currently WIP

## Features

- Promise-first API by default (callback API also available via `tidb/callback`)
- Defaults to TiDB port `4000`
- Supports `tidb://` and `mysql://` connection URIs
- Automatically enables TLS 1.2 for TiDB Cloud (`*.tidbcloud.com`) hosts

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

## License

MIT.
