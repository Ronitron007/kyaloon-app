import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { retainUser } from './auth-user'
import { supabase, supabaseConfigured } from './supabase'

type AuthContextType = {
  session: Session | null
  user: User | null
  loading: boolean
  configured: boolean
  getToken: () => string | null
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  loading: true,
  configured: false,
  getToken: () => null,
  signOut: async () => {},
})

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const applySession = useCallback((next: Session | null) => {
    setSession(next)
    const nextUser = next?.user ?? null
    setUser(prev => retainUser(prev, nextUser))
    setLoading(false)
  }, [])

  useEffect(() => {
    let cancelled = false
    supabase.auth.getSession().then(({ data: { session: next } }) => {
      if (cancelled) return
      applySession(next)
    }).catch(() => {
      if (!cancelled) setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      applySession(next)
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [applySession])

  const getToken = useCallback(() => session?.access_token ?? null, [session])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
  }, [])

  const value = useMemo(() => ({
    session,
    user,
    loading,
    configured: supabaseConfigured,
    getToken,
    signOut,
  }), [session, user, loading, getToken, signOut])

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
