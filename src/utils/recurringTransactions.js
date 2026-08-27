/**
 * Gastos/ingresos fijos automáticos ("recurrentes") — alquiler, suscripciones,
 * nómina... Las plantillas viven en `group.recurringTransactions` (array
 * inline en el doc del grupo, igual patrón que `cleaningSettings`). Cada
 * mes, en el día configurado, `api/daily-reminders.js` genera una
 * transacción normal a partir de la plantilla — ver ese archivo.
 *
 * Forma de una plantilla:
 *   { id, label, amount, type: 'expense'|'income',
 *     paymentMode: 'common'|'individual'|'external', category,
 *     paidBy, splitAmong: [uid...], dayOfMonth (1-28), active,
 *     createdBy, createdAt (Date.now(), NUNCA serverTimestamp() dentro
 *     de un array) }
 */

export function defaultRecurringTransactions() {
  return []
}

/** Id determinista de la transacción generada para una plantilla en un mes concreto ('YYYY-MM'). */
export function recurringTxKeyOf(templateId, yyyyMM) {
  return `recurring_${templateId}_${yyyyMM}`
}
