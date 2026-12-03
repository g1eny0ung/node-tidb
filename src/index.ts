import mysql from 'mysql2/promise'
import type {
  Connection as PromiseConnectionType,
  Pool,
  PoolCluster,
  PoolClusterOptions,
} from 'mysql2/promise'
import {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  wrapPoolCluster,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolOptions,
} from './config.js'
import {
  TIDB_RETRYABLE_ERROR_CODES,
  isRetryableTiDBError,
  withTransaction,
  type TiDBTransactionMode,
  type TransactionOptions,
} from './transaction.js'
import {
  formatStaleReadTimestamp,
  withStaleRead,
  type StaleReadOptions,
} from './stale-read.js'
import {
  withReadEngine,
  withReplicaRead,
  type ReadEngine,
  type ReplicaReadMode,
} from './htap.js'
import {
  setTiDBSessionVariables,
  type TiDBSessionVariables,
} from './session.js'
import {
  getClusterInfo,
  getTiDBVersion,
  parseTiDBVersion,
  type ClusterNodeInfo,
  type TiDBVersionInfo,
} from './diagnostics.js'
import {
  createVectorTypeCast,
  formatVector,
  parseVector,
  parseVectorFloat32,
  vectorDistanceFunction,
  type VectorDistanceMetric,
  type VectorInput,
  type VectorTypeCastOptions,
} from './vector.js'
import {
  batchDml,
  buildBatchDmlSql,
  type BatchDmlDryRunOptions,
  type BatchDmlDryRunResult,
  type BatchDmlExecuteOptions,
  type BatchDmlOptions,
  type BatchDmlResult,
} from './batch.js'

export type * from 'mysql2/promise'
export {
  Connection,
  PoolConnection,
  escape,
  escapeId,
  format,
  raw,
  expand,
  setMaxParserCache,
  clearParserCache,
} from 'mysql2/promise'
export const {
  Types,
  Charsets,
  CharsetToEncoding,
  TypedParameter,
} = mysql

const rawMysqlPromise = mysql as unknown as {
  PromisePool: unknown
  PromiseConnection: unknown
  PromisePoolConnection: unknown
}

export const PromisePool = rawMysqlPromise.PromisePool
export const PromiseConnection = rawMysqlPromise.PromiseConnection
export const PromisePoolConnection = rawMysqlPromise.PromisePoolConnection

export {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolOptions,
}
export {
  TIDB_RETRYABLE_ERROR_CODES,
  isRetryableTiDBError,
  withTransaction,
  type TiDBTransactionMode,
  type TransactionOptions,
}
export {
  formatStaleReadTimestamp,
  withStaleRead,
  type StaleReadOptions,
}
export {
  withReadEngine,
  withReplicaRead,
  type ReadEngine,
  type ReplicaReadMode,
}
export {
  setTiDBSessionVariables,
  type TiDBSessionVariables,
}
export {
  getClusterInfo,
  getTiDBVersion,
  parseTiDBVersion,
  type ClusterNodeInfo,
  type TiDBVersionInfo,
}
export {
  createVectorTypeCast,
  formatVector,
  parseVector,
  parseVectorFloat32,
  vectorDistanceFunction,
  type VectorDistanceMetric,
  type VectorInput,
  type VectorTypeCastOptions,
}
export {
  batchDml,
  buildBatchDmlSql,
  type BatchDmlDryRunOptions,
  type BatchDmlDryRunResult,
  type BatchDmlExecuteOptions,
  type BatchDmlOptions,
  type BatchDmlResult,
}

export interface TiDBPoolCluster extends PoolCluster {
  add(config: TiDBPoolOptions): void
  add(group: string, connectionUri: string): void
  add(group: string, config: TiDBPoolOptions): void
}

export function createConnection(
  config: string | TiDBConnectionOptions,
): Promise<PromiseConnectionType> {
  return mysql.createConnection(normalizeConfig(config))
}

export function createPool(config: string | TiDBPoolOptions): Pool {
  return mysql.createPool(normalizeConfig(config))
}

export function createPoolCluster(
  config?: PoolClusterOptions,
): TiDBPoolCluster {
  return wrapPoolCluster<PoolCluster, TiDBPoolCluster>(
    mysql.createPoolCluster(config),
  )
}

export type TiDBPromiseClient = Omit<
  typeof mysql,
  | 'createConnection'
  | 'createPool'
  | 'createPoolCluster'
  | 'createServer'
  | 'authPlugins'
> & {
  DEFAULT_TIDB_PORT: typeof DEFAULT_TIDB_PORT
  DEFAULT_TIDB_CLOUD_SSL: typeof DEFAULT_TIDB_CLOUD_SSL
  isTiDBCloudHost: typeof isTiDBCloudHost
  normalizeConfig: typeof normalizeConfig
  createConnection: typeof createConnection
  createPool: typeof createPool
  createPoolCluster: typeof createPoolCluster
  TIDB_RETRYABLE_ERROR_CODES: typeof TIDB_RETRYABLE_ERROR_CODES
  isRetryableTiDBError: typeof isRetryableTiDBError
  withTransaction: typeof withTransaction
  formatStaleReadTimestamp: typeof formatStaleReadTimestamp
  withStaleRead: typeof withStaleRead
  withReadEngine: typeof withReadEngine
  withReplicaRead: typeof withReplicaRead
  setTiDBSessionVariables: typeof setTiDBSessionVariables
  parseTiDBVersion: typeof parseTiDBVersion
  getTiDBVersion: typeof getTiDBVersion
  getClusterInfo: typeof getClusterInfo
  formatVector: typeof formatVector
  parseVector: typeof parseVector
  parseVectorFloat32: typeof parseVectorFloat32
  vectorDistanceFunction: typeof vectorDistanceFunction
  createVectorTypeCast: typeof createVectorTypeCast
  buildBatchDmlSql: typeof buildBatchDmlSql
  batchDml: typeof batchDml
}

const tidb: TiDBPromiseClient = {
  ...mysql,
  DEFAULT_TIDB_PORT,
  DEFAULT_TIDB_CLOUD_SSL,
  isTiDBCloudHost,
  normalizeConfig,
  createConnection,
  createPool,
  createPoolCluster,
  TIDB_RETRYABLE_ERROR_CODES,
  isRetryableTiDBError,
  withTransaction,
  formatStaleReadTimestamp,
  withStaleRead,
  withReadEngine,
  withReplicaRead,
  setTiDBSessionVariables,
  parseTiDBVersion,
  getTiDBVersion,
  getClusterInfo,
  formatVector,
  parseVector,
  parseVectorFloat32,
  vectorDistanceFunction,
  createVectorTypeCast,
  buildBatchDmlSql,
  batchDml,
}

export default tidb
