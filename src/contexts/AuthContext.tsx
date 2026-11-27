import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'

import { recordAccessLog, type UserRole } from '@/services/userService'
import { isUserAdmin, isUserSuperAdmin } from '@/services/authorizationService'
import {
  startUserPlaySession,
  closeUserPlaySession,
  initializeSessionTracker,
} from '@/services/userPlaySessionTracker'

export interface AuthUser {
  id: string
  email: string
  name: string
  avatar?: string
  role: UserRole
  last_login_at?: string
  is_disabled?: boolean
}

interface AuthContextValue {
  user: AuthUser | null
  loading: boolean
  isAdmin: boolean
  isSuperAdmin: boolean
  login: (email: string, password: string) => Promise<void>
  signup: (name: string, email: string, password: string, passwordConfirm: string) => Promise<void>
  logout: () => void
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const mapUser = (record: Record<string, unknown>): AuthUser => {
  let role: UserRole = 'PLAYER'
  const rawRole = String(record.role ?? '')
  if (rawRole === 'SUPERADMIN') role = 'SUPERADMIN'
  else if (rawRole === 'admin') role = 'admin'
  else if (rawRole === 'PLAYER') role = 'PLAYER'
  else role = 'user'

  return {
    id: String(record.id ?? ''),
    email: String(record.email ?? ''),
    name: String(record.name ?? record.email ?? 'Manager'),
    avatar: String(record.avatar ?? ''),
    role,
    last_login_at: record.last_login_at ? String(record.last_login_at) : undefined,
    is_disabled: Boolean(record.is_disabled),
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() =>
    pb.authStore.record ? mapUser(pb.authStore.record as unknown as Record<string, unknown>) : null,
  )
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Inicializa listeners do rastreador de sessão de uso (ANLY-01)
    const cleanupTracker = initializeSessionTracker()

    const remove = pb.authStore.onChange((_token, record) => {
      const nextUser = record ? mapUser(record as unknown as Record<string, unknown>) : null
      setUser(nextUser)
      if (nextUser && !nextUser.is_disabled) {
        void startUserPlaySession(nextUser.id)
      } else if (!nextUser) {
        void closeUserPlaySession()
      }
    }, true)

    // Se houver sessão inicial, validar no servidor para checar suspensão ativa
    if (pb.authStore.isValid && pb.authStore.record) {
      pb.collection('users')
        .authRefresh()
        .then((auth) => {
          const mapped = mapUser(auth.record as unknown as Record<string, unknown>)
          if (mapped.is_disabled) {
            pb.authStore.clear()
            setUser(null)
            void closeUserPlaySession()
          } else {
            setUser(mapped)
            void startUserPlaySession(mapped.id)
          }
        })
        .catch(() => {
          // Se o refresh falhou por conta suspensa (403), desloga
          pb.authStore.clear()
          setUser(null)
          void closeUserPlaySession()
        })
        .finally(() => {
          setLoading(false)
        })
    } else {
      setLoading(false)
    }

    return () => {
      cleanupTracker()
      remove()
    }
  }, [])

  const isAdmin = isUserAdmin(user)
  const isSuperAdmin = isUserSuperAdmin(user)

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAdmin,
      isSuperAdmin,
      login: async (email, password) => {
        const auth = await pb.collection('users').authWithPassword(email, password)
        const mapped = mapUser(auth.record as unknown as Record<string, unknown>)
        if (mapped.is_disabled) {
          pb.authStore.clear()
          setUser(null)
          throw new Error('Sua conta foi desativada pela administração.')
        }
        setUser(mapped)
        // Gravação assíncrona não bloqueante de LOGIN
        void recordAccessLog(mapped.id, 'LOGIN')
        // Inicia sessão de uso (ANLY-01)
        void startUserPlaySession(mapped.id)
      },
      signup: async (name, email, password, passwordConfirm) => {
        const createdUser = await pb.collection('users').create({
          name,
          email,
          password,
          passwordConfirm,
          role: 'PLAYER',
        })
        // Gravação assíncrona não bloqueante de SIGNUP
        if (createdUser?.id) {
          void recordAccessLog(createdUser.id, 'SIGNUP')
        }
        await pb.collection('users').requestVerification(email)
      },
      logout: () => {
        if (user?.id) {
          void recordAccessLog(user.id, 'LOGOUT')
          // Encerra sessão de jogo com persistência de active_seconds (ANLY-01)
          void closeUserPlaySession()
        }
        // OFFLINE-02A: Logout explícito encerra o acesso local da sessão
        try {
          localStorage.removeItem('apex_offline_authorized_context')
        } catch {
          // Ignora
        }
        pb.authStore.clear()
        setUser(null)
      },
      refresh: async () => {
        if (pb.authStore.isValid) {
          const auth = await pb.collection('users').authRefresh()
          const mapped = mapUser(auth.record as unknown as Record<string, unknown>)
          if (mapped.is_disabled) {
            pb.authStore.clear()
            setUser(null)
            return
          }
          setUser(mapped)
        }
      },
    }),
    [loading, user, isAdmin, isSuperAdmin],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth deve ser usado dentro de AuthProvider')
  return value
}
