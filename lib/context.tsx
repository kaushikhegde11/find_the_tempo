'use client'

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { Song } from './types'
import { Platform, DEFAULT_PLATFORMS, PLATFORMS } from '@/components/platform-toggle'

interface AppContextType {
  songs: Song[]
  setSongs: (songs: Song[]) => void
  selectedPlatforms: Platform[]
  setSelectedPlatforms: (platforms: Platform[]) => void
  reset: () => void
  /** False until the saved session has been read back on the client. */
  hydrated: boolean
  /** Shown on Results when some screenshots in the last scan could not be read. */
  scanNotice: string | null
  setScanNotice: (notice: string | null) => void
}

const AppContext = createContext<AppContextType | undefined>(undefined)

// NOTE: Not pushed to the website yet (findthetempo.netlify.app). The live
// site keeps songs in memory only, so a refresh empties the results. This
// version also saves them to sessionStorage: they survive a refresh and are
// cleared when the tab closes. Nothing is stored on a server.
const STORAGE_KEY = 'find-the-tempo:session:v1'
const PLATFORM_KEYS = new Set<string>(PLATFORMS.map((p) => p.key))

interface SavedSession {
  songs: Song[]
  selectedPlatforms: Platform[]
}

function isSong(value: unknown): value is Song {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  return typeof s.id === 'string' && typeof s.originalName === 'string'
}

function readSession(): SavedSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    const songs = Array.isArray(data?.songs) ? data.songs.filter(isSong) : []
    const platforms = Array.isArray(data?.selectedPlatforms)
      ? data.selectedPlatforms.filter((p: unknown): p is Platform => typeof p === 'string' && PLATFORM_KEYS.has(p))
      : []
    return {
      songs,
      selectedPlatforms: platforms.length > 0 ? platforms : DEFAULT_PLATFORMS,
    }
  } catch {
    // Storage blocked (private mode, disabled cookies) or corrupt data: start fresh.
    return null
  }
}

function writeSession(session: SavedSession) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  } catch {
    // Storage full or blocked: keep working in memory only.
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [songs, setSongs] = useState<Song[]>([])
  const [selectedPlatforms, setSelectedPlatforms] = useState<Platform[]>(DEFAULT_PLATFORMS)
  const [hydrated, setHydrated] = useState(false)
  // Not saved to sessionStorage: it only describes the scan just finished.
  const [scanNotice, setScanNotice] = useState<string | null>(null)

  // Restore after mount so server and first client render match.
  useEffect(() => {
    const saved = readSession()
    if (saved) {
      setSongs(saved.songs)
      setSelectedPlatforms(saved.selectedPlatforms)
    }
    setHydrated(true)
  }, [])

  // Save on every change, but only after restoring, so the empty initial
  // state never overwrites a saved session.
  useEffect(() => {
    if (hydrated) writeSession({ songs, selectedPlatforms })
  }, [hydrated, songs, selectedPlatforms])

  const reset = useCallback(() => {
    setSongs([])
    setSelectedPlatforms(DEFAULT_PLATFORMS)
    setScanNotice(null)
  }, [])

  return (
    <AppContext.Provider
      value={{
        songs,
        setSongs,
        selectedPlatforms,
        setSelectedPlatforms,
        reset,
        hydrated,
        scanNotice,
        setScanNotice,
      }}
    >
      {children}
    </AppContext.Provider>
  )
}

export function useAppContext() {
  const context = useContext(AppContext)
  if (context === undefined) {
    throw new Error('useAppContext must be used within AppProvider')
  }
  return context
}
