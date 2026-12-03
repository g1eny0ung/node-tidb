import mysql from 'mysql2'
import mysqlPromise from 'mysql2/promise'
import type {
  Connection as CallbackConnectionType,
  Pool,
  PoolCluster,
  PoolClusterOptions,
} from 'mysql2'
import type {
  Connection as PromiseConnectionType,
  Pool as PromisePoolType,
  PoolCluster as PromisePoolClusterType,
} from 'mysql2/promise'
import {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  wrapPoolCluster,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolClusterLike,
  type TiDBPoolOptions,
} from './config.js'

export type * from 'mysql2'
export {
  Connection,
  PoolConnection,
  escape,
  escapeId,
  format,
  raw,
  expand,
  createServer,
  setMaxParserCache,
  clearParserCache,
} from 'mysql2'
export const {
  Types,
  Charsets,
  CharsetToEncoding,
  TypedParameter,
} = mysql

export {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolOptions,
}

export type TiDBCallbackPoolCluster = TiDBPoolClusterLike<PoolCluster>
export type TiDBPromisePoolCluster = TiDBPoolClusterLike<PromisePoolClusterType>

export function createConnection(
  config: string | TiDBConnectionOptions,
): CallbackConnectionType {
  return mysql.createConnection(normalizeConfig(config))
}

export const connect = createConnection

export function createPool(config: string | TiDBPoolOptions): Pool {
  return mysql.createPool(normalizeConfig(config))
}

export function createPoolCluster(
  config?: PoolClusterOptions,
): TiDBCallbackPoolCluster {
  return wrapPoolCluster(mysql.createPoolCluster(config))
}

export function createConnectionPromise(
  config: string | TiDBConnectionOptions,
): Promise<PromiseConnectionType> {
  return mysqlPromise.createConnection(normalizeConfig(config))
}

export function createPoolPromise(
  config: string | TiDBPoolOptions,
): PromisePoolType {
  return mysqlPromise.createPool(normalizeConfig(config))
}

export function createPoolClusterPromise(
  config?: PoolClusterOptions,
): TiDBPromisePoolCluster {
  return wrapPoolCluster(mysqlPromise.createPoolCluster(config))
}

export type TiDBCallbackClient = Omit<
  typeof mysql,
  'createConnection' | 'createPool' | 'createPoolCluster'
> & {
  DEFAULT_TIDB_PORT: typeof DEFAULT_TIDB_PORT
  DEFAULT_TIDB_CLOUD_SSL: typeof DEFAULT_TIDB_CLOUD_SSL
  isTiDBCloudHost: typeof isTiDBCloudHost
  normalizeConfig: typeof normalizeConfig
  createConnection: typeof createConnection
  connect: typeof connect
  createPool: typeof createPool
  createPoolCluster: typeof createPoolCluster
  createConnectionPromise: typeof createConnectionPromise
  createPoolPromise: typeof createPoolPromise
  createPoolClusterPromise: typeof createPoolClusterPromise
}

const tidb: TiDBCallbackClient = {
  ...mysql,
  DEFAULT_TIDB_PORT,
  DEFAULT_TIDB_CLOUD_SSL,
  isTiDBCloudHost,
  normalizeConfig,
  createConnection,
  connect,
  createPool,
  createPoolCluster,
  createConnectionPromise,
  createPoolPromise,
  createPoolClusterPromise,
}

export default tidb
