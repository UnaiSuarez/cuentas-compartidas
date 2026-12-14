import assert from 'node:assert/strict'
import test from 'node:test'
import { compareTransactions, transactionRunningBalances } from '../src/utils/transactionHistory.js'
import { calculateGroupSummary } from '../src/utils/calculateSettlement.js'

test('historial existente: ingreso 100 y gasto 20 dejan 100 y 80, aunque lleguen invertidos', () => {
  const income = { id: 'income', date: '2026-12-01', type: 'income', amount: 100 }
  const expense = { id: 'expense', date: '2026-12-02', type: 'expense', amount: 20 }
  const transactions = [expense, income]
  const balances = transactionRunningBalances(transactions)
  assert.equal(balances.get('income'), 100)
  assert.equal(balances.get('expense'), 80)
  assert.deepEqual(transactions, [expense, income])
  // Consultar una fila filtrada conserva su saldo global; invertir la lista tampoco lo altera.
  assert.equal(transactions.filter(tx => tx.type === 'expense').map(tx => balances.get(tx.id))[0], 80)
  assert.deepEqual(transactionRunningBalances([...transactions].reverse()), balances)
  assert.equal(transactionRunningBalances([income, { ...expense, amount: 30 }]).get('expense'), 70)
  assert.equal(transactionRunningBalances([expense]).get('expense'), -20)
})

test('desempate estable: fecha, alta e id; admite Timestamp y registros antiguos sin alta', () => {
  const stamp = date => ({ toDate: () => new Date(date) })
  const transactions = [
    { id: 'c', date: stamp('2026-12-01'), createdAt: stamp('2026-12-02'), type: 'expense', amount: 20 },
    { id: 'b', date: '2026-12-01', createdAt: '2026-12-02', type: 'income', amount: 100 },
    { id: 'a', date: '2026-12-01', type: 'income', amount: 10 },
  ]
  assert.deepEqual([...transactions].sort(compareTransactions).map(tx => tx.id), ['a', 'b', 'c'])
  assert.deepEqual([...transactionRunningBalances(transactions).values()], [10, 110, 90])
  assert.deepEqual([...transactionRunningBalances([...transactions].reverse()).values()], [10, 110, 90])
})

test('céntimos exactos y paridad con saldo colectivo: gastos comunes, externos y formatos antiguos', () => {
  const transactions = [
    { id:'1', date:'2026-12-01', tipo:'ingreso', monto:0.1 },
    { id:'2', date:'2026-12-02', type:'income', amount:0.2 },
    { id:'3', date:'2026-12-03', type:'expense', paymentMode:'common', amount:0.3 },
    { id:'4', date:'2026-12-04', type:'expense', paymentMode:'external', amount:40 },
    { id:'5', date:'2026-12-05', type:'expense', paymentMode:'individual', amount:2 },
  ]
  const balances = transactionRunningBalances(transactions)
  assert.equal(balances.get('3'), 0)
  assert.equal(balances.get('4'), 0)
  assert.equal(balances.get('5'), -2)
  for (let i = 0; i < transactions.length; i++) {
    assert.equal(balances.get(transactions[i].id), Math.round(calculateGroupSummary(transactions.slice(0, i + 1), []).saldoColectivo * 100) / 100)
  }
})
