import type { ConnectionOptions, PoolOptions, SslOptions } from 'mysql2'

export const DEFAULT_TIDB_PORT = 4000

export const DEFAULT_TIDB_CLOUD_SSL: Readonly<SslOptions> = Object.freeze({
  minVersion: 'TLSv1.2',
  rejectUnauthorized: true,
  verifyIdentity: true,
})

export interface TiDBExtraOptions {
  /**
   * Explicitly enable or disable TiDB Cloud TLS defaults (`minVersion: 'TLSv1.2'`, `rejectUnauthorized: true`, `verifyIdentity: true`).
   * When omitted, TLS is automatically enabled for `*.tidbcloud.com` hosts unless `ssl` is already provided.
   */
  tidbCloud?: boolean
}

export type TiDBConnectionOptions = ConnectionOptions & TiDBExtraOptions
export type TiDBPoolOptions = PoolOptions & TiDBExtraOptions

const TIDB_CLOUD_HOST_PATTERN = /(^|\.)tidbcloud\.com$/i

/**
 * Returns true if the given hostname belongs to TiDB Cloud (`*.tidbcloud.com`).
 */
export function isTiDBCloudHost(host?: string): boolean {
  if (!host) {
    return false
  }
  return TIDB_CLOUD_HOST_PATTERN.test(host.trim())
}

function normalizeUri(uri: string): {
  uri: string
  hostname: string
  hasSslParam: boolean
} {
  const normalizedProtocolUri = uri.replace(/^tidb:\/\//i, 'mysql://')
  const parsed = new URL(normalizedProtocolUri)

  if (!parsed.port) {
    parsed.port = String(DEFAULT_TIDB_PORT)
  }

  return {
    uri: parsed.toString(),
    hostname: parsed.hostname,
    hasSslParam: parsed.searchParams.has('ssl'),
  }
}

/**
 * Normalizes TiDB connection/pool configuration into mysql2-compatible options:
 * - Defaults `port` to `4000` when neither `port` nor `socketPath` is specified.
 * - Supports `tidb://` connection URIs (normalized to `mysql://`).
 * - Automatically enables TLS 1.2 for `*.tidbcloud.com` hosts (or when `tidbCloud: true`)
 *   unless `ssl` is explicitly configured.
 */
export function normalizeConfig(
  config: string | TiDBConnectionOptions,
): ConnectionOptions
export function normalizeConfig(
  config: string | TiDBPoolOptions,
): PoolOptions
export function normalizeConfig(
  config: string | TiDBConnectionOptions | TiDBPoolOptions,
): ConnectionOptions | PoolOptions {
  if (typeof config === 'string') {
    const { uri, hostname, hasSslParam } = normalizeUri(config)
    const normalized: ConnectionOptions = { uri }

    if (isTiDBCloudHost(hostname) && !hasSslParam) {
      normalized.ssl = { ...DEFAULT_TIDB_CLOUD_SSL }
    }

    return normalized
  }

  const { tidbCloud, ...rest } = config
  const normalized: ConnectionOptions | PoolOptions = { ...rest }

  let hostForCloudCheck = normalized.host
  let hasUriSslParam = false

  if (normalized.uri) {
    const parsedUri = normalizeUri(normalized.uri)
    normalized.uri = parsedUri.uri
    hostForCloudCheck ??= parsedUri.hostname
    hasUriSslParam = parsedUri.hasSslParam
  } else if (normalized.port === undefined && !normalized.socketPath) {
    normalized.port = DEFAULT_TIDB_PORT
  }

  const shouldEnableCloudSsl =
    tidbCloud === true ||
    (tidbCloud !== false && isTiDBCloudHost(hostForCloudCheck))

  if (shouldEnableCloudSsl && normalized.ssl === undefined && !hasUriSslParam) {
    normalized.ssl = { ...DEFAULT_TIDB_CLOUD_SSL }
  } else if (normalized.ssl && typeof normalized.ssl === 'object') {
    normalized.ssl = { ...normalized.ssl }
  }

  return normalized
}

export type TiDBPoolClusterLike<TCluster> = Omit<TCluster, 'add'> & {
  add(config: TiDBPoolOptions): void
  add(group: string, connectionUri: string): void
  add(group: string, config: TiDBPoolOptions): void
}

/**
 * Wraps a mysql2 PoolCluster instance so every `add(...)` call normalizes TiDB defaults
 * (port 4000, `tidb://` URIs, TiDB Cloud TLS, and safe SSL cloning).
 */
export function wrapPoolCluster<
  TCluster extends { add: (...args: any[]) => unknown },
>(cluster: TCluster): TiDBPoolClusterLike<TCluster> {
  const originalAdd = cluster.add.bind(cluster)
  cluster.add = ((
    groupOrConfig: string | TiDBPoolOptions,
    config?: string | TiDBPoolOptions,
  ) => {
    if (typeof groupOrConfig === 'string') {
      if (config !== undefined) {
        return originalAdd(groupOrConfig, normalizeConfig(config))
      }
      return originalAdd(groupOrConfig)
    }
    return originalAdd(normalizeConfig(groupOrConfig))
  }) as TCluster['add']

  return cluster as unknown as TiDBPoolClusterLike<TCluster>
}
