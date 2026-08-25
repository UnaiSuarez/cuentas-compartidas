/**
 * Helpers compartidos entre las funciones serverless de /api.
 * No es una ruta propia — Vercel ignora los archivos que empiezan por "_".
 */

import { createRemoteJWKSet, jwtVerify } from 'jose'

const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
const jwks = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL))

/**
 * Verifica un ID token de Firebase Auth contra las claves públicas de
 * Firebase (sin necesidad de una service account: no hace falta ningún
 * secreto nuevo). Devuelve el uid o null si no es válido.
 */
export async function verifyFirebaseToken(authHeader) {
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID
  if (!authHeader?.startsWith('Bearer ') || !projectId) return null
  const token = authHeader.slice('Bearer '.length)
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    })
    return typeof payload.sub === 'string' ? payload.sub : null
  } catch {
    return null
  }
}
