import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { serverEnv } from './env'
import { bearerToken } from './security'
import { profileHasPremium, type ProfileAccess } from './masking'

let admin: SupabaseClient | null = null

/** Service-role client. Server only: bypasses RLS. Never import this from a client component. */
export function adminClient(): SupabaseClient {
  if (admin) return admin
  const env = serverEnv()
  admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return admin
}

export interface Viewer {
  userId: string | null
  hasPremium: boolean
  isAdmin: boolean
}

/** Resolves who is calling the API from the Supabase access token in the Authorization header. */
export async function resolveViewer(headers: Headers): Promise<Viewer> {
  const anonymous: Viewer = { userId: null, hasPremium: false, isAdmin: false }
  const token = bearerToken(headers)
  if (!token) return anonymous

  const db = adminClient()
  const { data: userData, error } = await db.auth.getUser(token)
  if (error || !userData.user) return anonymous

  const { data: profile } = await db
    .from('profiles')
    .select('role, membership_tier, subscription_expires_at')
    .eq('id', userData.user.id)
    .maybeSingle<ProfileAccess>()

  return {
    userId: userData.user.id,
    hasPremium: profileHasPremium(profile ?? null),
    isAdmin: profile?.role === 'ADMIN',
  }
}
