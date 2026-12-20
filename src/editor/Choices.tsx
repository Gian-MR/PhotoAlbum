import { useMemo, useRef, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react'
import {
  type Album,
  createPage,
  templates,
  type Layout,
  decorations,
  decoration,
  type Decoration,
  type Item,
  type Page,
  W,
  H,
} from '../album/model'
import { PageImage } from './Artboard'

type ListProps = {
  album: Album
  index: number
  choose: (n: number) => void
  add: () => void
  move: (delta: number) => void
  remove: () => void
  duplicate: () => void
}
export function PageList({ album, index, choose, add, move, remove, duplicate }: ListProps) {
  const thumbs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const current = thumbs.current?.querySelector('[aria-pressed="true"]')
    current?.scrollIntoView({ block: 'nearest' })
  }, [index, album.pages.length])
  const pages = [album.cover, ...album.pages]
  const pageIds = pages.map((p) => p.id).join(',')
  const [visible, setVisible] = useState(() => new Set<string>())
  useEffect(() => {
    const inView = new Set<string>()
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = entry.target.getAttribute('data-page')!
        if (entry.isIntersecting) inView.add(id)
        else inView.delete(id)
      }
      setVisible(new Set(inView))
    })
    thumbs.current!.querySelectorAll('[data-page]').forEach((button) => observer.observe(button))
    return () => observer.disconnect()
  }, [pageIds])
  return (
    <div className="page-list">
      <div className="page-list-head">
        <h2>Pages</h2>
        <button className="icon" onClick={add} aria-label="Add page" title="Add page">
          <Plus />
        </button>
      </div>
      <div className="page-thumbs" ref={thumbs}>
        {pages.map((p, i) => (
          <button
            key={p.id}
            data-page={p.id}
            onClick={() => choose(i - 1)}
            aria-pressed={index === i - 1}
            aria-label={i ? 'Page ' + i + ' ' + p.title : 'Cover'}
          >
            {visible.has(p.id) ? (
              <PageImage page={p} trim={i === 0 && album.trim} small />
            ) : (
              <span aria-hidden style={{ width: '100%', aspectRatio: W / H, background: p.color }} />
            )}
            <span>{i ? i + ' · ' + (p.title || 'Untitled') : 'Cover'}</span>
          </button>
        ))}
        <button className="soft add-leaf" onClick={add}>
          <Plus /> New page
        </button>
      </div>
      {index !== -1 && (
        <div className="layer-tools">
          <button
            disabled={index === 0}
            onClick={() => move(-1)}
            aria-label="Move page earlier"
            title="Move page earlier"
          >
            <ArrowUp />
          </button>
          <button
            disabled={index === album.pages.length - 1}
            onClick={() => move(1)}
            aria-label="Move page later"
            title="Move page later"
          >
            <ArrowDown />
          </button>
          <button onClick={duplicate} aria-label="Duplicate page" title="Duplicate page">
            <Copy />
          </button>
          <button
            disabled={album.pages.length === 1}
            onClick={remove}
            aria-label="Delete page"
            title="Delete page"
          >
            <Trash2 />
          </button>
        </div>
      )}
    </div>
  )
}
export function LayoutChoices({ pick, newPage }: { pick: (layout: Layout) => void; newPage: boolean }) {
  const layouts = useMemo(
    () => (Object.keys(templates) as Layout[]).map((t) => [t, createPage(t)] as const),
    [],
  )
  return (
    <>
      <p className="hint">
        {newPage
          ? 'Create a page, then move and resize anything.'
          : 'Rearrange your prints. Existing notes and decorations stay in place.'}
      </p>
      <div className="layout-grid">
        {layouts.map(([key, p]) => (
          <button key={key} onClick={() => pick(key)}>
            <PageImage page={p} small />
            {templates[key]}
          </button>
        ))}
      </div>
    </>
  )
}
function shape(design: Decoration['design']) {
  if (design === 'tape') return decoration(design, 303, 484, 315, 74, -8, '#daa27b')
  if (design === 'envelope') return decoration(design, 255, 418, 390, 262, -5, '#be9869')
  if (design === 'heart' || design === 'star')
    return decoration(design, 356, 454, 188, 184, 8, design === 'heart' ? '#953549' : '#bc8740')
  return decoration(design, 306, 341, 289, 408, -12)
}
export function DecorationChoices({ add }: { add: (i: Item) => void }) {
  const entries = useMemo(
    () =>
      (Object.keys(decorations) as Decoration['design'][]).map((d) => {
        const p: Page = createPage()
        p.material = 'ivory'
        p.color = '#fff7eb'
        const s = shape(d),
          ratio = 655 / Math.max(s.w, s.h)
        p.items = [
          {
            ...s,
            x: 450 - (s.w * ratio) / 2,
            y: 550 - (s.h * ratio) / 2,
            w: s.w * ratio,
            h: s.h * ratio,
          },
        ]
        return [d, p] as const
      }),
    [],
  )
  return (
    <div className="layout-grid stickers">
      {entries.map(([d, page]) => (
        <button key={d} onClick={() => add(shape(d))}>
          <PageImage page={page} small />
          {decorations[d]}
        </button>
      ))}
    </div>
  )
}
