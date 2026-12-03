import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import mysql from 'mysql2'
import mysqlPromise from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import tidb, {
  Charsets,
  CharsetToEncoding,
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  TypedParameter,
  Types,
  createConnection,
  createPool,
  createPoolCluster,
  isTiDBCloudHost,
  normalizeConfig,
} from '../src/index.js'
import tidbCallback, {
  Charsets as CallbackCharsets,
  Types as CallbackTypes,
  connect as callbackConnect,
  createConnection as createCallbackConnection,
  createConnectionPromise,
  createPool as createCallbackPool,
  createPoolCluster as createCallbackPoolCluster,
  createPoolClusterPromise,
  createPoolPromise,
  createServer,
} from '../src/callback.js'

const require = createRequire(import.meta.url)

describe('isTiDBCloudHost', () => {
  it('matches TiDB Cloud hosts case-insensitively', () => {
    expect(isTiDBCloudHost('gateway01.us-west-2.prod.aws.tidbcloud.com')).toBe(
      true,
    )
    expect(isTiDBCloudHost('GATEWAY01.AP-NORTHEAST-1.TIDBCLOUD.COM')).toBe(true)
    expect(isTiDBCloudHost('tidbcloud.com')).toBe(true)
  })

  it('does not match non-TiDB-Cloud hosts', () => {
    expect(isTiDBCloudHost('127.0.0.1')).toBe(false)
    expect(isTiDBCloudHost('localhost')).toBe(false)
    expect(isTiDBCloudHost('fakedtidbcloud.com')).toBe(false)
    expect(isTiDBCloudHost(undefined)).toBe(false)
  })
})

describe('normalizeConfig', () => {
  it('defaults port to 4000 when omitted', () => {
    const config = normalizeConfig({ host: '127.0.0.1', user: 'root' })
    expect(config).toEqual({
      host: '127.0.0.1',
      user: 'root',
      port: DEFAULT_TIDB_PORT,
    })
  })

  it('preserves explicit port and does not set port when socketPath is used', () => {
    expect(
      normalizeConfig({ host: '127.0.0.1', port: 4001, user: 'root' }),
    ).toEqual({
      host: '127.0.0.1',
      port: 4001,
      user: 'root',
    })

    expect(
      normalizeConfig({ socketPath: '/tmp/tidb.sock', user: 'root' }),
    ).toEqual({
      socketPath: '/tmp/tidb.sock',
      user: 'root',
    })
  })

  it('does not mutate the input object and strips tidbCloud option', () => {
    const input = { host: '127.0.0.1', user: 'root', tidbCloud: true }
    const normalized = normalizeConfig(input)

    expect(input).toEqual({ host: '127.0.0.1', user: 'root', tidbCloud: true })
    expect('tidbCloud' in normalized).toBe(false)
    expect(normalized.ssl).toEqual(DEFAULT_TIDB_CLOUD_SSL)
  })

  it('clones ssl objects so frozen DEFAULT_TIDB_CLOUD_SSL works with mysql2 ConnectionConfig', () => {
    const normalized = normalizeConfig({
      host: '127.0.0.1',
      user: 'root',
      ssl: DEFAULT_TIDB_CLOUD_SSL,
    })

    expect(normalized.ssl).toEqual(DEFAULT_TIDB_CLOUD_SSL)
    expect(normalized.ssl).not.toBe(DEFAULT_TIDB_CLOUD_SSL)
    expect(Object.isFrozen(normalized.ssl)).toBe(false)

    // mysql2 mutates ssl.rejectUnauthorized in ConnectionConfig constructor
    const ConnectionConfigCtor = (
      mysql as unknown as {
        ConnectionConfig: new (cfg: unknown) => { ssl?: unknown }
      }
    ).ConnectionConfig
    expect(() => new ConnectionConfigCtor(normalized)).not.toThrow()
  })

  it('auto-enables TLS 1.2 with hostname verification for TiDB Cloud hosts unless overridden', () => {
    expect(DEFAULT_TIDB_CLOUD_SSL).toEqual({
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      verifyIdentity: true,
    })

    const cloudHost = 'gateway01.us-west-2.prod.aws.tidbcloud.com'

    expect(normalizeConfig({ host: cloudHost, user: 'root' })).toEqual({
      host: cloudHost,
      user: 'root',
      port: 4000,
      ssl: DEFAULT_TIDB_CLOUD_SSL,
    })

    const customSsl = { minVersion: 'TLSv1.3', rejectUnauthorized: true }
    expect(
      normalizeConfig({ host: cloudHost, user: 'root', ssl: customSsl }),
    ).toEqual({
      host: cloudHost,
      user: 'root',
      port: 4000,
      ssl: customSsl,
    })

    expect(
      normalizeConfig({ host: cloudHost, user: 'root', tidbCloud: false }),
    ).toEqual({
      host: cloudHost,
      user: 'root',
      port: 4000,
    })
  })

  it('supports tidb:// and mysql:// URIs with default port 4000 and TiDB Cloud TLS', () => {
    expect(normalizeConfig('tidb://root@127.0.0.1/test')).toEqual({
      uri: 'mysql://root@127.0.0.1:4000/test',
    })

    expect(
      normalizeConfig(
        'tidb://user:pass@gateway01.us-west-2.prod.aws.tidbcloud.com/test',
      ),
    ).toEqual({
      uri: 'mysql://user:pass@gateway01.us-west-2.prod.aws.tidbcloud.com:4000/test',
      ssl: DEFAULT_TIDB_CLOUD_SSL,
    })

    expect(
      normalizeConfig(
        'mysql://user:pass@gateway01.us-west-2.prod.aws.tidbcloud.com:4000/test?ssl=%7B%22rejectUnauthorized%22%3Atrue%7D',
      ),
    ).toEqual({
      uri: 'mysql://user:pass@gateway01.us-west-2.prod.aws.tidbcloud.com:4000/test?ssl=%7B%22rejectUnauthorized%22%3Atrue%7D',
    })
  })
})

describe('PoolCluster and callback factory normalization', () => {
  it('normalizes port 4000 and TiDB Cloud TLS in promise createPoolCluster().add()', async () => {
    const cluster = createPoolCluster()
    cluster.add('LOCAL', { host: '127.0.0.1', user: 'root' })
    cluster.add('CLOUD', {
      host: 'gateway01.us-west-2.prod.aws.tidbcloud.com',
      user: 'root',
    })
    cluster.add(
      'URI',
      'tidb://user:pass@gateway01.us-west-2.prod.aws.tidbcloud.com/test',
    )
    cluster.add({ host: '127.0.0.1', user: 'root' })
    cluster
      .on('warn', () => {})
      .add('CHAINED', { host: '127.0.0.1', user: 'root', tidbCloud: true })

    const coreNodes = (
      cluster as unknown as {
        poolCluster: {
          _nodes: Record<
            string,
            {
              pool: {
                config: {
                  connectionConfig: { port: number; ssl?: unknown }
                }
              }
            }
          >
        }
      }
    ).poolCluster._nodes

    expect(coreNodes.LOCAL!.pool.config.connectionConfig.port).toBe(4000)
    expect(coreNodes.CLOUD!.pool.config.connectionConfig.port).toBe(4000)
    expect(coreNodes.CLOUD!.pool.config.connectionConfig.ssl).toMatchObject(
      DEFAULT_TIDB_CLOUD_SSL,
    )
    expect(coreNodes.URI!.pool.config.connectionConfig.port).toBe(4000)
    expect(coreNodes.URI!.pool.config.connectionConfig.ssl).toMatchObject(
      DEFAULT_TIDB_CLOUD_SSL,
    )
    expect(coreNodes['CLUSTER::1']!.pool.config.connectionConfig.port).toBe(
      4000,
    )
    expect(coreNodes.CHAINED!.pool.config.connectionConfig.ssl).toMatchObject(
      DEFAULT_TIDB_CLOUD_SSL,
    )

    await cluster.end()
  })

  it('normalizes port 4000 and TiDB Cloud TLS in callback createPoolCluster and *Promise factories', async () => {
    const cbCluster = createCallbackPoolCluster()
    cbCluster
      .on('warn', () => {})
      .add('CLOUD', {
        host: 'gateway01.us-west-2.prod.aws.tidbcloud.com',
        user: 'root',
        tidbCloud: true,
      })
    const cbNodes = (
      cbCluster as unknown as {
        _nodes: Record<
          string,
          {
            pool: {
              config: { connectionConfig: { port: number; ssl?: unknown } }
            }
          }
        >
      }
    )._nodes
    expect(cbNodes.CLOUD!.pool.config.connectionConfig.port).toBe(4000)
    expect(cbNodes.CLOUD!.pool.config.connectionConfig.ssl).toMatchObject(
      DEFAULT_TIDB_CLOUD_SSL,
    )
    await new Promise<void>((res, rej) =>
      cbCluster.end((err) => (err ? rej(err) : res())),
    )

    const pPool = createPoolPromise({
      host: 'gateway01.us-west-2.prod.aws.tidbcloud.com',
      user: 'root',
    })
    const pPoolCfg = (
      pPool as unknown as {
        pool: { config: { connectionConfig: { port: number; ssl?: unknown } } }
      }
    ).pool.config.connectionConfig
    expect(pPoolCfg.port).toBe(4000)
    expect(pPoolCfg.ssl).toMatchObject(DEFAULT_TIDB_CLOUD_SSL)
    await pPool.end()

    const pCluster = createPoolClusterPromise()
    pCluster
      .on('warn', () => {})
      .add('LOCAL', { host: '127.0.0.1', user: 'root', tidbCloud: false })
    const pClusterNodes = (
      pCluster as unknown as {
        poolCluster: {
          _nodes: Record<
            string,
            { pool: { config: { connectionConfig: { port: number } } } }
          >
        }
      }
    ).poolCluster._nodes
    expect(pClusterNodes.LOCAL!.pool.config.connectionConfig.port).toBe(4000)
    await pCluster.end()
  })
})

describe('module exports', () => {
  it('exposes both named and default exports for promise and callback entry points', () => {
    expect(typeof createConnection).toBe('function')
    expect(typeof createPool).toBe('function')
    expect(typeof createPoolCluster).toBe('function')
    expect(tidb.createConnection).toBe(createConnection)
    expect(tidb.createPool).toBe(createPool)
    expect(tidb.createPoolCluster).toBe(createPoolCluster)
    expect(typeof Types).toBe('object')
    expect(typeof Charsets).toBe('object')
    expect(Array.isArray(CharsetToEncoding)).toBe(true)
    expect(typeof TypedParameter).toBe('object')
    expect('createServer' in tidb).toBe(false)
    expect('authPlugins' in tidb).toBe(false)
    // @ts-expect-error authPlugins does not exist on mysql2/promise default client
    void tidb.authPlugins

    expect(typeof createCallbackConnection).toBe('function')
    expect(callbackConnect).toBe(createCallbackConnection)
    expect(tidbCallback.connect).toBe(createCallbackConnection)
    expect(typeof createCallbackPool).toBe('function')
    expect(typeof createCallbackPoolCluster).toBe('function')
    expect(typeof createConnectionPromise).toBe('function')
    expect(typeof createPoolPromise).toBe('function')
    expect(typeof createPoolClusterPromise).toBe('function')
    expect(typeof createServer).toBe('function')
    expect(typeof CallbackTypes).toBe('object')
    expect(typeof CallbackCharsets).toBe('object')
    expect(tidbCallback.createConnection).toBe(createCallbackConnection)
    expect(tidbCallback.createPool).toBe(createCallbackPool)
    expect(tidbCallback.createPoolCluster).toBe(createCallbackPoolCluster)
    expect(tidbCallback.createConnectionPromise).toBe(createConnectionPromise)
    expect(tidbCallback.createPoolPromise).toBe(createPoolPromise)
    expect(tidbCallback.createPoolClusterPromise).toBe(createPoolClusterPromise)
  })

  it('aligns built dist ESM and CJS exports when dist artifacts exist', async () => {
    const distIndexMjs = resolve(process.cwd(), 'dist/index.mjs')
    const distCallbackMjs = resolve(process.cwd(), 'dist/callback.mjs')
    const distIndexCjs = resolve(process.cwd(), 'dist/index.cjs')
    const distCallbackCjs = resolve(process.cwd(), 'dist/callback.cjs')

    if (!existsSync(distIndexMjs)) {
      return
    }

    const esmMain = await import(distIndexMjs)
    const esmCallback = await import(distCallbackMjs)
    const cjsMain = require(distIndexCjs)
    const cjsCallback = require(distCallbackCjs)

    expect('createServer' in esmMain).toBe(false)
    expect('authPlugins' in esmMain).toBe(false)
    expect('createServer' in cjsMain).toBe(false)
    expect('authPlugins' in cjsMain).toBe(false)

    // Ensure every mysql2/promise runtime export is preserved on tidb (both ESM and CJS)
    for (const key of Object.keys(mysqlPromise)) {
      expect(key in esmMain).toBe(true)
      expect(key in cjsMain).toBe(true)
    }

    // Ensure every mysql2 runtime export is preserved on tidb/callback (both ESM and CJS)
    for (const key of Object.keys(mysql)) {
      expect(key in esmCallback).toBe(true)
      expect(key in cjsCallback).toBe(true)
    }
  })
})
