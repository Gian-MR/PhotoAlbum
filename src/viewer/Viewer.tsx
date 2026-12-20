import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Volume2,
  BookHeart,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  GalleryHorizontalEnd,
  Grid2X2,
  Info,
  Minus,
  Move3D,
  PencilLine,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { clamp, memories, type Album, type Filters } from '../album/model'
import { rest, type Motion, type SceneProps } from '../scene/common'
import { Gallery, MediaView, PageDetails } from './Gallery'
import { FlatBook, BookBoundary } from './FlatBook'
import { useGestures } from './useGestures'
import { ambience, nextTrack, type Track } from '../garden/sound'
import { gardenInvitation, gardenNote } from '../album/invitation'
import './viewer.css'

const Book = lazy(() => import('../scene/Book'))
function useMatch(query: string) {
  const [matches, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query),
      update = () => set(mq.matches)
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [query])
  return matches
}
function has3D() {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  } catch {
    return false
  }
}
type Props = { album: Album; start?: number; onEdit?: (index: number) => void; preview?: boolean }
export function Viewer({ album, start = -1, onEdit, preview = false }: Props) {
  const single = useMatch('(max-width: 720px), (max-aspect-ratio: 1/1)')
  const book = useMemo(() => {
    const spread = !single && album.pages.length % 2 === 0
    const ending = spread ? [gardenNote, gardenInvitation] : [gardenInvitation]
    return { ...album, pages: [...album.pages, ...ending] }
  }, [single, album])
  const mobile = useMatch('(max-width: 720px), (pointer: coarse)')
  const reduce = useMatch('(prefers-reduced-motion: reduce)')
  const [gpu, setGpu] = useState(has3D)
  const [ready, setReady] = useState(false)
  const [page, setPage] = useState(start)
  const aligned = useCallback((n: number) => (single || n < 0 ? n : n - (n % 2)), [single])
  const index = aligned(page)
  const [move, setMove] = useState<Motion | null>(null)
  const [view, setView] = useState(rest)
  const [tool, setTool] = useState<'pan' | 'rotate'>('pan')
  const [gallery, setGallery] = useState(false)
  const [filters, setFilters] = useState<Filters>({})
  const [media, setMedia] = useState('')
  const [details, setDetails] = useState(false)
  const [highlight, setHighlight] = useState('')
  const [intro, setIntro] = useState(!reduce && start === -1 && Boolean(album.message))
  const [quiet, setQuiet] = useState(false)
  const [animalMode, setAnimalMode] = useState(false)
  const [garden, setGarden] = useState(false)
  const [night, setNight] = useState(false)
  const [gardenSettled, setGardenSettled] = useState(false)
  const inGarden = garden || gardenSettled
  const [track, setTrack] = useState<Track>('Off')
  const next = nextTrack[track]
  const musicLabel = `Music: ${track}. Tap to ${next === 'Off' ? 'turn music off' : 'play ' + next}.`
  const pendingAudio = useRef<AudioContext | null>(null)
  const stopSound = useRef<ReturnType<typeof ambience> | null>(null)
  useEffect(() => () => stopSound.current?.(), [])
  function toggleGarden() {
    stopSound.current?.()
    stopSound.current = null
    setTrack('Off')
    setGarden((v) => !v)
    showUI()
  }
  const taps = useRef(0)
  const brandTimer = useRef<number | undefined>(undefined)
  const idle = useRef(0)
  const stage = useRef<HTMLDivElement>(null)
  const closed = index === -1
  const all = useMemo(() => memories(album), [album])
  const visible = album.pages.slice(Math.max(0, index), Math.max(0, index) + (single ? 1 : 2))
  const ending = index === album.pages.length
  const last = index + (single ? 1 : 2) >= book.pages.length
  const overlay = gallery || media || details
  const showUI = useCallback(() => {
    setQuiet(false)
    window.clearTimeout(idle.current)
    idle.current = window.setTimeout(() => setQuiet(true), 4800)
  }, [])
  const onReady = useCallback(() => setReady(true), [])
  const finish = useCallback(() => {
    if (move) {
      setPage(move.to)
      setMove(null)
      showUI()
    }
  }, [move, showUI])
  useEffect(() => {
    const el = stage.current
    const fallback = () => setGpu(false)
    el?.addEventListener('webglcontextlost', fallback, true)
    return () => {
      el?.removeEventListener('webglcontextlost', fallback, true)
      clearTimeout(idle.current)
    }
  }, [])
  useEffect(() => {
    if (!ready || !intro) return
    const timer = window.setTimeout(() => setIntro(false), Math.max(1900, album.message.length * 55))
    return () => clearTimeout(timer)
  }, [ready, intro, album.message])
  useEffect(() => {
    if (!highlight || move) return
    const timer = window.setTimeout(() => setHighlight(''), 3200)
    return () => clearTimeout(timer)
  }, [highlight, move])
  useEffect(() => {
    if (move && aligned(move.to) !== move.to) {
      setPage(move.to)
      setMove(null)
    }
  }, [aligned, move])
  // Touch, mouse and keyboard activation share one sequence. Commit only
  // the longest matching gesture so a triple never changes visitor settings.
  useEffect(
    () => () => {
      window.clearTimeout(brandTimer.current)
      taps.current = 0
      void pendingAudio.current?.close()
      pendingAudio.current = null
    },
    [index, move, overlay, garden],
  )
  function activateBrand() {
    window.clearTimeout(brandTimer.current)
    if (++taps.current === 3) {
      taps.current = 0
      toggleGarden()
      return
    }
    // Unlock audio during the user gesture on iOS. Stay silent until the
    // single tap is confirmed, as it might be the start of an exit.
    if (garden && next !== 'Off' && taps.current === 1 && typeof AudioContext !== 'undefined') {
      const ctx = new AudioContext()
      pendingAudio.current = ctx
      // A rapid exit may close a suspended WebKit context before it wakes.
      if (ctx.state === 'suspended')
        void ctx.resume().catch((error) => {
          if (ctx.state !== 'closed') console.error(error)
        })
    }
    brandTimer.current = window.setTimeout(() => {
      const count = taps.current
      taps.current = 0
      if (garden) {
        if (count === 1 && typeof AudioContext !== 'undefined') {
          stopSound.current?.()
          stopSound.current = next === 'Off' ? null : ambience(pendingAudio.current!, next)
          setTrack(next)
        } else void pendingAudio.current?.close()
        pendingAudio.current = null
      } else if (count === 2) setAnimalMode((active) => !active)
      else if (!closed) go(-1)
    }, 375)
  }
  function reset() {
    setView(rest)
    setTool('pan')
  }
  function go(n: number, id = '', swipe?: Motion['swipe']) {
    if (inGarden || move || n < -1 || n >= book.pages.length) return
    setIntro(false)
    reset()
    showUI()
    setHighlight(id)
    const to = aligned(n)
    if (to !== index) setMove({ from: index, to, swipe })
    else setPage(n)
  }
  function step(n: number, swipe?: Motion['swipe']) {
    if (closed) {
      if (n > 0) go(0)
      return
    }
    go(Math.max(-1, index + n * (single ? 1 : 2)), '', swipe)
  }
  function zoom(delta: number) {
    const z = clamp(view.zoom + delta, 0.75, 3)
    setView({ ...view, zoom: z, panX: z > 1 ? view.panX : 0, panY: z > 1 ? view.panY : 0 })
  }
  const { handlers, pull, pullSide, onHit, previewTurn, pinch } = useGestures({
    view,
    setView,
    mobile,
    index,
    last,
    single,
    reduce,
    closed,
    turning: !!move || intro || inGarden,
    tool: mobile ? 'pan' : tool,
    open: () => go(0),
    step,
    onSelect: (id) => (id === gardenInvitation.id ? toggleGarden() : setMedia(id)),
  })
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (overlay || move || e.metaKey || e.ctrlKey || e.altKey) return
      if (inGarden) {
        if (garden && e.key === 'Escape') toggleGarden()
        return
      }
      showUI()
      if (intro) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          setIntro(false)
        }
        return
      }
      switch (e.key) {
        case 'ArrowRight':
          step(1)
          break
        case 'ArrowLeft':
          step(-1)
          break
        case 'Home':
          go(-1)
          break
        case 'End':
          go(album.pages.length)
          break
        case 'Escape':
          reset()
          break
        case '+':
        case '=':
          if (!closed) zoom(0.25)
          break
        case '-':
          if (!closed) zoom(-0.25)
          break
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const props: SceneProps = {
    garden,
    gardenSettled,
    onNightChange: setNight,
    onGardenSettled: setGardenSettled,
    animalMode,
    album: book,
    index,
    intro,
    paused: Boolean(overlay),
    single,
    reduce,
    move,
    onFinish: finish,
    view,
    previewTurn,
    pinch,
    pull,
    pullSide,
    highlight,
    onHit,
    onReady,
  }
  const title = closed
    ? album.cover.title
    : visible
        .map((p) => p.title)
        .filter(Boolean)
        .join(' · ')
  const memoriesButton = (
    <button
      className="porcelain memories"
      disabled={!!move}
      onClick={() => {
        setIntro(false)
        setGallery(true)
      }}
      aria-label="Memories"
    >
      <Grid2X2 />
      <span>Memories</span>
    </button>
  )
  const idleClass = quiet && !inGarden && !closed && !overlay && !move
  return (
    <main
      className={
        'viewer ' +
        (mobile ? 'mobile ' : '') +
        (inGarden ? 'garden ' : '') +
        (inGarden && night ? 'night ' : '') +
        (closed ? 'is-closed ' : '') +
        (idleClass ? 'quiet ' : '') +
        (move ? 'moving ' : '') +
        (intro ? 'intro ' : '') +
        (ready ? 'ready' : '')
      }
      onPointerMove={inGarden ? undefined : showUI}
      onPointerDownCapture={showUI}
      onFocus={showUI}
    >
      <div
        ref={stage}
        className={'stage ' + (mobile ? 'pan' : tool) + (view.zoom > 1 ? ' magnified' : '')}
        {...handlers}
        aria-busy={garden !== gardenSettled}
        aria-label={inGarden ? 'The Garden' : 'Album'}
        data-renderer={gpu ? '3d' : 'flat'}
        data-page={index + 1}
      >
        {gpu ? (
          <BookBoundary fallback={<FlatBook {...props} />}>
            <Suspense fallback={null}>
              <Book {...props} />
            </Suspense>
          </BookBoundary>
        ) : (
          <FlatBook {...props} />
        )}
      </div>
      <header className="viewer-top controls" inert={intro || !!move || (!garden && gardenSettled)}>
        <button
          className="brand"
          title={
            garden
              ? musicLabel + ' Triple-tap or Esc to return'
              : 'Return to cover · Double-tap to toggle animals · Triple-tap for The Garden'
          }
          style={{ touchAction: 'manipulation' }}
          aria-pressed={garden ? track !== 'Off' : animalMode}
          aria-label={
            garden ? 'Keepsake. ' + musicLabel + ' Triple-tap to return to album' : 'Return to cover'
          }
          disabled={!!move}
          onClick={activateBrand}
        >
          <BookHeart strokeWidth={1.5} />
          Keepsake{' '}
          {track !== 'Off' && (
            <>
              <Volume2 size={16} />
              <span className="garden-track">{track}</span>
            </>
          )}
        </button>
        {inGarden && (
          <button
            className="porcelain return-album"
            aria-label="Back to album"
            disabled={!garden}
            onClick={toggleGarden}
          >
            <BookOpen />
            <span>Back to album</span>
          </button>
        )}
        <div className="viewer-tools">
          {(closed ? onEdit : !mobile) && memoriesButton}
          {onEdit && (
            <button
              className="porcelain"
              disabled={!!move}
              onClick={() => onEdit(Math.min(index, album.pages.length - 1))}
              aria-label={preview ? 'Back to editor' : 'Edit album'}
            >
              {preview ? <X /> : <PencilLine />}
              <span>{preview ? 'Back to editor' : 'Edit album'}</span>
            </button>
          )}
        </div>
      </header>
      <div className="sr" aria-live="polite">
        {garden
          ? 'The Garden. ' + musicLabel + ' Triple-tap to return to the album.'
          : ending
            ? gardenInvitation.notes
            : (closed ? 'Album cover' : 'Page ' + (index + 1)) + ' ' + title}
      </div>
      {closed ? (
        <div className="unwrap controls" inert={intro || !!move}>
          {reduce && !intro && album.message.trim() && <p className="cover-message">{album.message}</p>}
          <button
            className="primary"
            aria-label="Open album"
            disabled={!!move || !ready}
            onClick={() => go(0)}
          >
            <BookOpen />
            Open album
            <ArrowRight />
          </button>
        </div>
      ) : (
        <footer className="reader-bottom controls">
          <button
            className="porcelain page-info"
            onClick={() => setDetails(true)}
            aria-label="Page details"
            disabled={!!move}
          >
            <Info />
            <span>Page details</span>
          </button>
          <div className="turn-nav porcelain">
            <button
              className="icon"
              disabled={!!move}
              onClick={() => step(-1)}
              aria-label={index === 0 ? 'Close album' : 'Previous page'}
            >
              <ChevronLeft />
            </button>
            <button
              className="pagination"
              onClick={() => (ending ? toggleGarden() : setDetails(true))}
              disabled={!!move}
              aria-label={ending ? 'Visit The Garden' : 'Read page notes'}
            >
              {ending ? (
                'The Garden'
              ) : (
                <>
                  {index + 1}
                  {visible.length === 2 ? '–' + (index + 2) : ''} <span> / {album.pages.length}</span>
                </>
              )}
            </button>
            <button
              className="icon"
              onClick={() => (last ? go(-1) : step(1))}
              disabled={!!move}
              aria-label={last ? 'Return to front cover' : 'Next page'}
            >
              {last ? <GalleryHorizontalEnd /> : <ChevronRight />}
            </button>
          </div>
          {mobile ? (
            memoriesButton
          ) : (
            <div className="camera porcelain">
              <button
                className="icon"
                aria-label="Zoom out"
                title="Zoom out"
                disabled={view.zoom <= 0.75}
                onClick={() => zoom(-0.25)}
              >
                <Minus />
              </button>
              <button
                className="icon"
                aria-label="Zoom in"
                title="Zoom in and drag to pan"
                disabled={view.zoom >= 3}
                onClick={() => zoom(0.25)}
              >
                <Plus />
              </button>
              <button
                className="icon"
                aria-label="Rotate"
                title="Rotate by dragging"
                aria-pressed={tool === 'rotate'}
                onClick={() => setTool(tool === 'pan' ? 'rotate' : 'pan')}
              >
                <Move3D />
              </button>
              <button className="icon" aria-label="Reset view" title="Reset view" onClick={reset}>
                <RotateCcw />
              </button>
            </div>
          )}
        </footer>
      )}
      {intro && (
        <div className="dedication" onClick={() => setIntro(false)}>
          <p>{album.message}</p>
        </div>
      )}
      {!ready && !intro && <span className="loading">Opening your album…</span>}
      {gallery && (
        <Gallery
          all={all}
          filters={filters}
          setFilters={setFilters}
          onClose={() => setGallery(false)}
          onPick={(m) => {
            setGallery(false)
            go(m.page, m.id)
          }}
        />
      )}
      {media && (
        <MediaView
          all={all}
          id={media}
          onNext={(m) => setMedia(m.id)}
          onClose={() => {
            const m = all.find((x) => x.id === media)
            setMedia('')
            if (m) go(m.page, m.id)
          }}
        />
      )}
      {details && (
        <PageDetails
          pages={ending ? [{ ...gardenInvitation, items: [] }] : visible}
          onClose={() => setDetails(false)}
          onPick={(id) => {
            setDetails(false)
            setMedia(id)
          }}
        />
      )}
    </main>
  )
}
