import { useCallback, useEffect, useRef, useState } from 'react'
import { retainSources } from '../album/sources'
import { usedSources, type Album } from '../album/model'
import { saveAlbum } from './storage'

type RecordState = { album: Album; page: number; sources: string[] }
export function useDraft(initial: Album) {
  const [current, setCurrent] = useState<RecordState>(() => ({
    album: initial,
    page: -1,
    sources: usedSources(initial),
  }))
  const latest = useRef(current)
  const past = useRef<RecordState[]>([]),
    future = useRef<RecordState[]>([])
  const last = useRef({ name: '', at: 0 })
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const saving = useRef<Album | undefined>(undefined)
  const save = useCallback(async (album: Album) => {
    saving.current = album
    setStatus('saving')
    try {
      await saveAlbum(album)
      if (latest.current.album === album) {
        setStatus('saved')
        setError('')
      }
    } catch (e) {
      if (latest.current.album === album) {
        setStatus('error')
        setError(
          e instanceof DOMException && e.name === 'QuotaExceededError'
            ? 'Not enough storage. Undo the last upload or export your site now.'
            : e instanceof Error
              ? e.message
              : 'Could not save this draft.',
        )
      }
    }
  }, [])
  const update = useCallback((next: RecordState) => {
    latest.current = next
    setCurrent(next)
  }, [])
  function select(page: number) {
    last.current.name = ''
    update({ ...latest.current, page })
  }
  function change(album: Album, page = latest.current.page, group = '') {
    const now = performance.now()
    let sources = usedSources(album)
    if (!group || group !== last.current.name || now - last.current.at > 850) {
      past.current.push(latest.current)
      if (past.current.length > 70) past.current.shift()
    } else {
      // A grouped drag leaves both stacks intact. Reuse the sorted keys to skip pruning.
      const previous = latest.current.sources
      if (sources.length === previous.length && sources.every((key, i) => key === previous[i]))
        sources = previous
    }
    last.current = { name: group, at: now }
    future.current = []
    update({ album, page, sources })
  }
  function travel(redo: boolean) {
    const dest = (redo ? future : past).current.pop()
    if (!dest) return
    last.current.name = ''
    ;(redo ? past : future).current.push(latest.current)
    update(dest)
  }
  useEffect(() => {
    if (current.album === initial && !saving.current) {
      setStatus('saved')
      return
    }
    const album = current.album
    setStatus('saving')
    const timer = setTimeout(() => {
      void save(album)
    }, 230)
    const flush = () => {
      if (document.visibilityState === 'hidden' && saving.current !== album) {
        clearTimeout(timer)
        void save(album)
      }
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
    }
  }, [current.album, initial, save])
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (status === 'saved') return
      if (status === 'saving') void save(latest.current.album)
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [save, status])
  useEffect(() => {
    // Prune after an operation, never while a batch of new files is being decoded.
    const keys = new Set(current.sources)
    for (const snapshot of [...past.current, ...future.current])
      for (const key of snapshot.sources) keys.add(key)
    retainSources(keys)
  }, [current.sources])
  return {
    album: current.album,
    page: current.page,
    error,
    change,
    select,
    travel,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    status,
    retry: () => save(latest.current.album),
  }
}
export type Draft = ReturnType<typeof useDraft>
