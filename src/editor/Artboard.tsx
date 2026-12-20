import { memo, useEffect, useRef, useState, type PointerEvent as RP } from 'react'
import { Hand, RotateCw, ZoomIn, ZoomOut } from 'lucide-react'
import { clamp, hitTest, type Item, type Page, W, H, uid } from '../album/model'
import { paint } from '../album/draw'
import { resources } from '../album/paper'

export const PageImage = memo(function PageImage({
  page,
  trim = false,
  small = false,
}: {
  page: Page
  trim?: boolean
  small?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const scale = small ? 0.25 : 1.5
  useEffect(() => {
    let active = true
    resources(page).then((images) => {
      if (active && ref.current) paint(ref.current.getContext('2d')!, page, images, { trim, edit: true })
    })
    return () => {
      active = false
    }
  }, [page, trim])
  return (
    <canvas ref={ref} width={W * scale} height={H * scale} style={{ backgroundColor: page.color }} />
  )
})

type Action = 'move' | 'rotate' | 'scale' | 'height' | 'width'
type Gesture = { id: number; key: string; start: Item; x: number; y: number; action: Action }
type Props = {
  page: Page
  trim: boolean
  bindingEdge: 'left' | 'right'
  selected?: Item
  choose: (id: string) => void
  replace: (item: Item, key: string) => void
  inspect: () => void
  addMedia: (id: string) => void
  upload: (files: File[], target?: string) => void
}
export function Artboard({
  page,
  trim,
  bindingEdge,
  selected,
  choose,
  replace,
  inspect,
  addMedia,
  upload,
}: Props) {
  const paper = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<Gesture | null>(null)
  const pan = useRef<{ id: number; x: number; y: number } | null>(null)
  const [panMode, setPanMode] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [over, setOver] = useState(false)
  const [guides, setGuides] = useState([false, false])
  function changeZoom(next: number) {
    setZoom(next)
    if (next <= 1) setPanMode(false)
  }
  function startPan(e: RP<HTMLDivElement>) {
    const view = e.currentTarget
    if (!panMode) {
      if (!paper.current?.contains(e.target as Node)) choose('')
      return
    }
    if (e.button !== 0 || !e.isPrimary || drag.current || pan.current) return
    e.preventDefault()
    view.setPointerCapture(e.pointerId)
    pan.current = { id: e.pointerId, x: e.clientX + view.scrollLeft, y: e.clientY + view.scrollTop }
  }
  function movePan(e: RP<HTMLDivElement>) {
    const start = pan.current
    if (!panMode || start?.id !== e.pointerId) return
    e.currentTarget.scrollTo(start.x - e.clientX, start.y - e.clientY)
  }
  function pos(e: { clientX: number; clientY: number }) {
    const box = paper.current!.getBoundingClientRect()
    return { x: (W * (e.clientX - box.left)) / box.width, y: (H * (e.clientY - box.top)) / box.height }
  }
  function down(e: RP, action: Action = 'move') {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    e.stopPropagation()
    const { x, y } = pos(e)
    const start = action === 'move' ? hitTest(page.items, x, y) : selected
    if (!start) {
      choose('')
      return
    }
    choose(start.id)
    paper.current!.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, key: uid(), start, x, y, action }
  }
  function move(e: RP) {
    const g = drag.current
    if (!g || g.id !== e.pointerId) return
    const { x, y } = pos(e)
    const { start: i, action, key } = g
    const dx = x - g.x,
      dy = y - g.y
    if (Math.abs(dx) + Math.abs(dy) < 1) return
    const next = { ...i }
    const cx = i.x + i.w / 2,
      cy = i.y + i.h / 2
    if (action === 'move') {
      const snapX = Math.abs(cx + dx - W / 2) < 7,
        snapY = Math.abs(cy + dy - H / 2) < 7
      setGuides([snapX, snapY])
      next.x = snapX ? (W - i.w) / 2 : clamp(i.x + dx, -i.w * 0.75, W - i.w * 0.25)
      next.y = snapY ? (H - i.h) / 2 : clamp(i.y + dy, -i.h * 0.75, H - i.h * 0.25)
    } else if (action === 'rotate') {
      const a = ((Math.atan2(y - cy, x - cx) - Math.atan2(g.y - cy, g.x - cx)) * 180) / Math.PI + i.angle
      const angle = ((a + 540) % 360) - 180
      next.angle = Math.abs(angle) < 3 ? 0 : Math.round(angle)
    } else {
      const a = (i.angle * Math.PI) / 180
      const localX = dx * Math.cos(a) + dy * Math.sin(a)
      const localY = dy * Math.cos(a) - dx * Math.sin(a)
      if (action === 'scale') {
        const factor = clamp(
          1 + (i.w * localX + i.h * localY) / (i.w * i.w + i.h * i.h),
          Math.max(36 / i.w, 30 / i.h),
          Math.min((1.6 * W) / i.w, (1.6 * H) / i.h),
        )
        next.w = i.w * factor
        next.h = i.h * factor
        if (next.kind === 'text') next.size = clamp(next.size * factor, 8, 300)
      } else if (action === 'width') next.w = clamp(i.w + localX, 36, 1.6 * W)
      else next.h = clamp(i.h + localY, 30, 1.6 * H)
      const dw = next.w - i.w,
        dh = next.h - i.h
      next.x += ((Math.cos(a) - 1) * dw - Math.sin(a) * dh) / 2
      next.y += ((Math.cos(a) - 1) * dh + Math.sin(a) * dw) / 2
    }
    replace(next, key)
  }
  function end(e: RP) {
    const g = drag.current
    if (!g || g.id !== e.pointerId) return
    drag.current = null
    setGuides([false, false])
    const p = pos(e)
    if (
      e.type === 'pointerup' &&
      g.action === 'move' &&
      Math.hypot(p.x - g.x, p.y - g.y) < 7 &&
      g.start.kind === 'photo' &&
      !g.start.asset
    )
      addMedia(g.start.id)
  }
  const s = selected
  return (
    <div
      className={'art-area' + (over ? ' drop' : '')}
      data-zoomed={zoom > 1}
      onKeyDown={(e) => {
        if (!panMode) return
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
        const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
        if (!dx && !dy && e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') setPanMode(false)
        else viewport.current?.scrollBy(dx * 48, dy * 48)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const { x, y } = pos(e),
          target = hitTest(page.items, x, y)
        upload([...e.dataTransfer.files], target?.kind === 'photo' ? target.id : undefined)
      }}
    >
      <div
        className={'art-scroll' + (panMode ? ' pan-mode' : '')}
        ref={viewport}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onLostPointerCapture={(e) => {
          if (pan.current?.id === e.pointerId) pan.current = null
        }}
      >
        <div className="art-inner">
          <div
            className="artboard"
            ref={paper}
            aria-label="Editable page"
            style={{ width: 'calc(var(--fit) * ' + zoom + ')' }}
            onPointerDown={(e) => down(e)}
            onPointerMove={move}
            onPointerCancel={end}
            onPointerUp={end}
            onDoubleClick={() => {
              if (s) inspect()
            }}
          >
            <PageImage page={page} trim={trim} />
            <div
              className={`binding-guide ${bindingEdge}`}
              role="img"
              aria-label={`Binding overlap area on the ${bindingEdge}`}
            >
              <span aria-hidden="true">Spine</span>
            </div>
            {guides[0] && <i className="guide x" />}
            {guides[1] && <i className="guide y" />}
            {s && (
              <div
                className="selection"
                style={{
                  left: (s.x / W) * 100 + '%',
                  top: (s.y / H) * 100 + '%',
                  width: (s.w / W) * 100 + '%',
                  height: (s.h / H) * 100 + '%',
                  transform: 'rotate(' + s.angle + 'deg)',
                }}
              >
                {(['scale', 'width', 'height', 'rotate'] as const).map((a) => (
                  <span key={a} className={'handle ' + a} onPointerDown={(e) => down(e, a)}>
                    {a === 'rotate' && <RotateCw size={15} />}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="art-zoom">
        <button
          className="pan-toggle"
          aria-label="Pan canvas"
          aria-pressed={panMode}
          title="Pan canvas by dragging or using the arrow keys"
          disabled={zoom <= 1}
          onClick={() => setPanMode(!panMode)}
        >
          <Hand /> Pan
        </button>
        <button
          aria-label="Zoom canvas out"
          disabled={zoom <= 0.75}
          onClick={() => changeZoom(zoom - 0.25)}
        >
          <ZoomOut />
        </button>
        <button title="Fit page" onClick={() => changeZoom(1)}>
          {zoom === 1 ? 'Fit' : Math.round(zoom * 100) + '%'}
        </button>
        <button
          aria-label="Zoom canvas in"
          disabled={zoom >= 2.5}
          onClick={() => changeZoom(zoom + 0.25)}
        >
          <ZoomIn />
        </button>
      </div>
    </div>
  )
}
