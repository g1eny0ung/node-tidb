import mysql from 'mysql2/promise'
import type { Connection, Pool, PoolCluster, PoolClusterOptions } from 'mysql2/promise'
import {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolOptions,
} from './config.js'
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
  type BatchDmlOptions,
  type BatchDmlResult,
} from './batch.js'

export * from 'mysql2/promise'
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
  type BatchDmlOptions,
  type BatchDmlResult,
}

export function createConnection(
  config: string | TiDBConnectionOptions,
): Promise<Connection> {
  return mysql.createConnection(normalizeConfig(config))
}

export function createPool(config: string | TiDBPoolOptions): Pool {
  return mysql.createPool(normalizeConfig(config))
}

export function createPoolCluster(config?: PoolClusterOptions): PoolCluster {
  return mysql.createPoolCluster(config)
}

export type TiDBPromiseClient = Omit<
  typeof mysql,
  'createConnection' | 'createPool' | 'createPoolCluster'
> & {
  DEFAULT_TIDB_PORT: typeof DEFAULT_TIDB_PORT
  DEFAULT_TIDB_CLOUD_SSL: typeof DEFAULT_TIDB_CLOUD_SSL
  isTiDBCloudHost: typeof isTiDBCloudHost
  normalizeConfig: typeof normalizeConfig
  createConnection: typeof createConnection
  createPool: typeof createPool
  createPoolCluster: typeof createPoolCluster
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
  formatVector,
  parseVector,
  parseVectorFloat32,
  vectorDistanceFunction,
  createVectorTypeCast,
  buildBatchDmlSql,
  batchDml,
}

export default tidb
