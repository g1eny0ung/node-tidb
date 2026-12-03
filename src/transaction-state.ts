import type { Connection } from 'mysql2/promise'

const SERVER_STATUS_IN_TRANS = 0x0001
const SERVER_STATUS_IN_TRANS_READONLY = 0x2000
const IN_TRANSACTION_STATUS_MASK =
  SERVER_STATUS_IN_TRANS | SERVER_STATUS_IN_TRANS_READONLY

const activeTransactions = new WeakSet<object>()

interface MaybeConnectionWithStatus {
  serverStatus?: unknown
  connection?: {
    serverStatus?: unknown
  }
}

function getUnderlyingConnection(conn: Connection): object {
  const inner = (conn as unknown as MaybeConnectionWithStatus).connection
  if (inner && typeof inner === 'object') {
    return inner
  }
  return conn
}

function getServerStatus(conn: Connection): number | undefined {
  const maybe = conn as unknown as MaybeConnectionWithStatus
  if (typeof maybe.serverStatus === 'number') {
    return maybe.serverStatus
  }
  if (typeof maybe.connection?.serverStatus === 'number') {
    return maybe.connection.serverStatus
  }
  return undefined
}

export function isConnectionInTransaction(conn: Connection): boolean {
  if (
    activeTransactions.has(conn) ||
    activeTransactions.has(getUnderlyingConnection(conn))
  ) {
    return true
  }

  const serverStatus = getServerStatus(conn)
  if (serverStatus !== undefined) {
    return (serverStatus & IN_TRANSACTION_STATUS_MASK) !== 0
  }

  return false
}

export function assertNotInTransaction(
  conn: Connection,
  helperName: string,
): void {
  if (isConnectionInTransaction(conn)) {
    throw new Error(
      `Cannot call ${helperName}() on a connection that already has an active transaction. ` +
        `Starting a new transaction would implicitly commit the existing transaction.`,
    )
  }
}

export function markTransactionActive(conn: Connection): void {
  activeTransactions.add(conn)
  activeTransactions.add(getUnderlyingConnection(conn))
}

export function unmarkTransactionActive(conn: Connection): void {
  activeTransactions.delete(conn)
  activeTransactions.delete(getUnderlyingConnection(conn))
}
