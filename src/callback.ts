import mysql from 'mysql2'
import mysqlPromise from 'mysql2/promise'
import type {
  Connection as CallbackConnectionType,
  ConnectionConfig as CallbackConnectionConfigType,
  Pool as CallbackPoolType,
  PoolCluster as CallbackPoolClusterType,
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
  type TiDBPoolOptions,
} from './config.js'

export type * from 'mysql2'
export {
  Connection,
  PoolConnection,
  authPlugins,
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

const rawMysql = mysql as unknown as {
  ConnectionConfig: unknown
  createQuery: (...args: any[]) => any
  Pool: unknown
  PoolCluster: unknown
}

export type ConnectionConfig = CallbackConnectionConfigType
export const ConnectionConfig = rawMysql.ConnectionConfig
export const createQuery = rawMysql.createQuery
export type Pool = CallbackPoolType
export const Pool = rawMysql.Pool
export type PoolCluster = CallbackPoolClusterType
export const PoolCluster = rawMysql.PoolCluster

export {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolOptions,
}

export interface TiDBCallbackPoolCluster extends CallbackPoolClusterType {
  add(config: TiDBPoolOptions): void
  add(group: string, connectionUri: string): void
  add(group: string, config: TiDBPoolOptions): void
}

export interface TiDBPromisePoolCluster extends PromisePoolClusterType {
  add(config: TiDBPoolOptions): void
  add(group: string, connectionUri: string): void
  add(group: string, config: TiDBPoolOptions): void
}

export function createConnection(
  config: string | TiDBConnectionOptions,
): CallbackConnectionType {
  return mysql.createConnection(normalizeConfig(config))
}

export const connect = createConnection

export function createPool(config: string | TiDBPoolOptions): CallbackPoolType {
  return mysql.createPool(normalizeConfig(config))
}

export function createPoolCluster(
  config?: PoolClusterOptions,
): TiDBCallbackPoolCluster {
  return wrapPoolCluster<CallbackPoolClusterType, TiDBCallbackPoolCluster>(
    mysql.createPoolCluster(config),
  )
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
  return wrapPoolCluster<PromisePoolClusterType, TiDBPromisePoolCluster>(
    mysqlPromise.createPoolCluster(config),
  )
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
