import {
  collection, query, where, getDocs, doc, getDoc,
  runTransaction, arrayUnion, serverTimestamp,
} from 'firebase/firestore'

export async function joinGroupByCode(db, uid, rawCode, { onJoined, notify } = {}) {
  const code = rawCode.trim().toUpperCase()
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error('Introduce un código de sala de 6 caracteres.')
  const matches = await getDocs(query(collection(db, 'groups'), where('code', '==', code)))
  if (matches.empty) throw new Error('Código de grupo no encontrado. Comprueba que sea correcto.')
  const groupRef = matches.docs[0].ref
  const userRef = doc(db, 'users', uid)

  // Antes de compartir sala no se pueden leer los perfiles de sus miembros.
  // Pertenencia y perfil se actualizan juntos; una repetición repara un perfil
  // desincronizado sin añadir duplicados ni reenviar el aviso de bienvenida.
  const { group, wasMember } = await runTransaction(db, async tx => {
    const [groupSnap, userSnap] = await Promise.all([tx.get(groupRef), tx.get(userRef)])
    if (!groupSnap.exists()) throw new Error('La sala ya no existe.')
    if (!userSnap.exists()) throw new Error('Completa tu perfil antes de unirte a una sala.')
    const group = groupSnap.data()
    const wasMember = group.memberIds.includes(uid)
    if (!wasMember && group.memberIds.length >= 10) throw new Error('El grupo está lleno (máximo 10 miembros).')
    if (!wasMember) tx.update(groupRef, { memberIds: arrayUnion(uid), updatedAt: serverTimestamp() })
    tx.update(userRef, { groupIds: arrayUnion(groupRef.id), updatedAt: serverTimestamp() })
    return { group, wasMember }
  })

  const profileSnap = await getDoc(userRef)
  const profile = { id: uid, ...profileSnap.data() }
  await onJoined?.(profile, groupRef.id)

  // Las notificaciones son posteriores al alta y no pueden convertir una
  // unión ya confirmada en un error por un perfil/token no disponible.
  if (!wasMember && notify) {
    try {
      const results = await Promise.allSettled(group.memberIds.map(id => getDoc(doc(db, 'users', id))))
      const members = results.filter(result => result.status === 'fulfilled' && result.value.exists())
        .map(result => ({ id: result.value.id, ...result.value.data() }))
      await notify(profile.name || 'Alguien', members, group.name)
    } catch (error) {
      console.warn('[joinGroup] La unión se completó; falló el aviso:', error.message)
    }
  }
  return groupRef.id
}
