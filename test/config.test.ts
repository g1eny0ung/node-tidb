import { describe, expect, it } from 'vitest'
import tidb, {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  createConnection,
  createPool,
  isTiDBCloudHost,
  normalizeConfig,
} from '../src/index.js'
import tidbCallback, {
  createConnection as createCallbackConnection,
  createPool as createCallbackPool,
} from '../src/callback.js'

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

describe('module exports', () => {
  it('exposes both named and default exports for promise and callback entry points', () => {
    expect(typeof createConnection).toBe('function')
    expect(typeof createPool).toBe('function')
    expect(tidb.createConnection).toBe(createConnection)
    expect(tidb.createPool).toBe(createPool)

    expect(typeof createCallbackConnection).toBe('function')
    expect(typeof createCallbackPool).toBe('function')
    expect(tidbCallback.createConnection).toBe(createCallbackConnection)
    expect(tidbCallback.createPool).toBe(createCallbackPool)
  })
})
