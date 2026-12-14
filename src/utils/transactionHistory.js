function timeOf(value) {
  if (value == null) return null
  const time = value?.toDate ? value.toDate().getTime() : new Date(value).getTime()
  return Number.isFinite(time) ? time : null
}

export const getTxDate = tx => timeOf(tx.date) ?? timeOf(tx.createdAt) ?? 0
export const getTxCreatedAt = tx => timeOf(tx.createdAt) ?? getTxDate(tx)

/** Orden contable estable; los movimientos del mismo día siguen el orden de alta. */
export function compareTransactions(a, b, sortBy = 'date') {
  const primary = sortBy === 'added' ? getTxCreatedAt : getTxDate
  const secondary = sortBy === 'added' ? getTxDate : getTxCreatedAt
  return primary(a) - primary(b) || secondary(a) - secondary(b)
    || String(a.id).localeCompare(String(b.id))
}

/** Saldo de la cuenta tras cada movimiento, usando SIEMPRE el historial completo.
 * Misma regla que calculateGroupSummary: ingresos menos gastos no externos.
 * Es derivado: no se escribe en Firestore ni depende de filtros/paginación.
 */
export function transactionRunningBalances(transactions) {
  const balances = new Map()
  let cents = 0
  for (const tx of [...transactions].sort(compareTransactions)) {
    const amount = Math.round(Number(tx.amount ?? tx.monto) * 100)
    const income = (tx.type || tx.tipo) === 'income' || (tx.type || tx.tipo) === 'ingreso'
    if (Number.isFinite(amount)) {
      if (income) cents += amount
      else if (tx.paymentMode !== 'external') cents -= amount
    }
    balances.set(tx.id, cents / 100)
  }
  return balances
}
