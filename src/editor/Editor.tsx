import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  BookHeart,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Flower2,
  Images,
  Layers,
  LayoutTemplate,
  NotebookPen,
  Plus,
  Redo2,
  Settings2,
  Sticker,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import {
  clamp,
  createAlbum,
  createPage,
  duplicatePage,
  frame,
  H,
  layout,
  lettering,
  uid,
  W,
  type Album,
  type Page,
  type Item,
  type Layout,
} from '../album/model'
import { Modal } from '../viewer/Gallery'
import { Artboard } from './Artboard'
import { insertMedia, type Upload } from './insert'
import { saveMedia } from './storage'
import { ExportDialog } from './ExportDialog'
import type { Draft } from './useDraft'
import { FlowerSettings, ItemSettings, PageSettings } from './Inspector'
import { DecorationChoices, LayoutChoices, PageList } from './Choices'
import './editor.css'

const narrow = matchMedia('(max-width: 960px)')

function wrapTab(e: KeyboardEvent, root: HTMLElement) {
  const controls = Array.from(
    root.querySelectorAll<HTMLElement>('button, input, select, textarea, summary'),
  ).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length)
  const first = controls[0]
  const last = controls.at(-1)
  if (!root.contains(document.activeElement) || e.target === (e.shiftKey ? first : last)) {
    e.preventDefault()
    const next = e.shiftKey ? last : first
    next?.focus()
  }
}

type Panel = 'page' | 'flowers' | 'item' | 'layouts' | 'decorations' | 'new' | 'pages'
type Confirm = 'album' | 'page' | 'blank'
type EditorProps = { draft: Draft; preview: (index: number, returnToEditor: boolean) => void }
export default function Editor({ draft, preview }: EditorProps) {
  const { album, page: index, select, change } = draft
  const cover = index === -1,
    p = cover ? album.cover : album.pages[index]
  const [selected, setSelected] = useState('')
  const [panel, setPanel] = useState<Panel>('page')
  const [sheet, setSheet] = useState(false)
  const [mobile, setMobile] = useState(narrow.matches)
  const modal = sheet && mobile
  const inspector = useRef<HTMLElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const currentPage = useRef<HTMLButtonElement>(null)
  const [confirm, setConfirm] = useState<Confirm>()
  const [publishing, setPublishing] = useState(false)
  const [busy, setBusy] = useState('')
  // A draft change prunes media that hasn't been attached to the album yet.
  const blocked = !!busy || modal
  const [notice, setNotice] = useState('')
  const demo = [album.cover, ...album.pages].some((p) =>
    p.items.some((i) => i.kind === 'photo' && i.asset?.sample),
  )
  const input = useRef<HTMLInputElement>(null),
    targetFile = useRef('')
  const selectedItem = p.items.find((i) => i.id === selected)
  const slot = p.items.findIndex((i) => i.id === selected)
  const title = {
    page: cover ? 'Cover' : 'Page settings',
    flowers: 'Flowers',
    item:
      selectedItem?.kind === 'text'
        ? 'Text'
        : selectedItem?.kind === 'decoration'
          ? 'Decoration'
          : selectedItem?.kind === 'photo' && selectedItem.asset?.kind === 'video'
            ? 'Video'
            : 'Photo',
    layouts: 'Layouts',
    decorations: 'Decorate',
    new: 'New page',
    pages: 'Pages',
  }[panel]
  const list = (
    <PageList
      album={album}
      index={index}
      add={() => show('new')}
      choose={choosePage}
      move={movePage}
      duplicate={copyPage}
      remove={() => setConfirm('page')}
    />
  )
  function show(tab: Panel) {
    setPanel(tab)
    setSheet(true)
    if (tab !== 'item') setSelected('')
  }
  function choosePage(n: number) {
    select(n)
    choose('')
  }
  function choose(id: string) {
    setSelected(id)
    setPanel(id ? 'item' : 'page')
    setSheet(false)
  }
  function setPage(page: Page, key?: string) {
    const next = cover
      ? { ...album, cover: page }
      : { ...album, pages: album.pages.map((v, n) => (n === index ? page : v)) }
    change(next, index, key && p.id + key)
  }
  function save(item: Item, key?: string) {
    setPage({ ...p, items: p.items.map((i) => (i.id === item.id ? item : i)) }, key)
  }
  function add(i: Item) {
    setPage({ ...p, items: [...p.items, i] })
    choose(i.id)
    if (i.kind === 'text') show('item')
  }
  function remove() {
    if (selected) {
      setPage({ ...p, items: p.items.filter((i) => i.id !== selected) })
      choose('')
    }
  }
  function copy() {
    if (selectedItem)
      add({
        ...structuredClone(selectedItem),
        id: uid(),
        x: selectedItem.x + 24,
        y: selectedItem.y + 24,
      })
  }
  function layer(delta: number) {
    const items = p.items.slice()
    const [item] = items.splice(slot, 1)
    items.splice(slot + delta, 0, item)
    setPage({ ...p, items })
  }
  function movePage(delta: number) {
    const pages = album.pages.slice()
    pages.splice(index, 1)
    pages.splice(index + delta, 0, p)
    change({ ...album, pages }, index + delta)
  }
  function copyPage() {
    const pages = album.pages.slice()
    pages.splice(index + 1, 0, duplicatePage(p))
    change({ ...album, pages }, index + 1)
    choose('')
  }
  function pick(key: Layout) {
    if (panel === 'new') {
      const pages = album.pages.slice(),
        at = cover ? pages.length : index + 1
      pages.splice(at, 0, createPage(key))
      change({ ...album, pages }, at)
      choose('')
    } else if (key === 'blank' && p.items.length) setConfirm('blank')
    else {
      setPage(layout(p, key))
      choose('')
    }
  }
  function accept() {
    if (confirm === 'page')
      change({ ...album, pages: album.pages.filter((_, n) => n !== index) }, Math.max(0, index - 1))
    if (confirm === 'blank') setPage({ ...p, items: [] })
    if (confirm === 'album') change(createAlbum(), -1)
    setConfirm(undefined)
    choose('')
  }
  function browse(target = '') {
    targetFile.current = target
    input.current!.value = ''
    input.current!.click()
  }
  async function upload(files: File[], target?: string) {
    if (!files.length || busy) return
    const results: Upload[] = [],
      errors: string[] = []
    setNotice('')
    for (const [n, file] of files.entries()) {
      setBusy('Adding ' + (n + 1) + ' of ' + files.length + '…')
      try {
        if (cover && file.type.startsWith('video/'))
          throw new Error('Choose a photo for the cover. Videos play on inside pages.')
        const asset = await saveMedia(file)
        results.push({ asset, title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ') })
      } catch (err) {
        errors.push(
          err instanceof DOMException && err.name === 'QuotaExceededError'
            ? 'There isn’t enough space in this browser. Try a smaller file.'
            : err instanceof Error
              ? err.message
              : 'Could not add this file.',
        )
      }
    }
    if (results.length) {
      const next = insertMedia(album, index, results, target)
      change(next.album, next.selectedPage)
      choose(next.selected)
      if (next.album.pages.length > album.pages.length)
        setNotice('Extra photos were placed on new pages.')
    }
    if (errors.length) setNotice(errors.join(' '))
    setBusy('')
  }
  function travel(redo: boolean) {
    draft.travel(redo)
    choose('')
  }
  useLayoutEffect(() => {
    const resize = () => {
      setMobile(narrow.matches)
      if (!narrow.matches) {
        setSheet(false)
        setPanel((tab) => (tab === 'pages' ? 'page' : tab))
      }
    }
    narrow.addEventListener('change', resize)
    resize()
    return () => narrow.removeEventListener('change', resize)
  }, [])
  useLayoutEffect(() => {
    if (!modal) return
    const trigger = opener.current
    return () => {
      if (narrow.matches) {
        const target = trigger?.isConnected ? trigger : currentPage.current
        target?.focus({ preventScroll: true })
      }
      opener.current = null
    }
  }, [modal])
  useLayoutEffect(() => {
    if (!modal || confirm || busy) return
    const root = inspector.current!
    if (!root.contains(document.activeElement)) root.querySelector('button')?.focus()
  }, [modal, panel, selected, confirm, busy])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (busy || publishing || confirm || e.isComposing) return
      if (modal) {
        if (e.key === 'Escape') {
          e.preventDefault()
          setSheet(false)
        }
        if (e.key === 'Tab') wrapTab(e, inspector.current!)
        return
      }
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      const cmd = e.ctrlKey || e.metaKey
      if (cmd && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        travel(e.shiftKey)
        return
      }
      if (e.key === 'Escape') {
        choose('')
        return
      }
      if (!selectedItem) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        remove()
      }
      if (cmd && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        copy()
      }
      const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
        dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
      if (dx || dy) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const { x, y, w, h } = selectedItem
        const nextX = clamp(x + dx * step, -w * 0.75, W - w * 0.25)
        const nextY = clamp(y + dy * step, -h * 0.75, H - h * 0.25)
        if (nextX !== x || nextY !== y) save({ ...selectedItem, x: nextX, y: nextY }, 'nudge')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <main className="editor">
      <input
        hidden
        ref={input}
        aria-label="Upload files"
        type="file"
        multiple
        accept={cover ? 'image/*' : 'image/*,video/*'}
        onChange={(e) => upload(Array.from(e.target.files || []), targetFile.current)}
      />
      <header className="editor-head" inert={blocked}>
        <button className="brand" aria-label="Back to album" onClick={() => preview(-1, false)}>
          <BookHeart />
          Keepsake
        </button>
        <div className="history" data-save={draft.status}>
          <button
            className="icon"
            aria-label="Undo"
            title="Undo"
            disabled={!draft.canUndo}
            onClick={() => travel(false)}
          >
            <Undo2 />
          </button>
          <button
            className="icon"
            aria-label="Redo"
            title="Redo"
            disabled={!draft.canRedo}
            onClick={() => travel(true)}
          >
            <Redo2 />
          </button>
        </div>
        {draft.status !== 'error' && (
          <span className="save-status" role="status">
            {draft.status === 'saved' ? (
              <>
                <Check /> Saved on device
              </>
            ) : (
              'Saving…'
            )}
          </span>
        )}
        <div className="editor-actions">
          {demo && (
            <button className="fresh" onClick={() => setConfirm('album')}>
              Start fresh
            </button>
          )}
          <button className="soft" onClick={() => preview(index, true)} aria-label="Preview">
            <Eye />
            <span>Preview</span>
          </button>
          <button className="primary" onClick={() => setPublishing(true)} aria-label="Export website">
            <Download />
            <span>Export site</span>
          </button>
        </div>
      </header>
      {!mobile && (
        <aside className="page-rail" inert={blocked}>
          {list}
        </aside>
      )}
      <div
        className="work"
        inert={blocked}
        onClickCapture={(e) => {
          // Tapping a button in Safari doesn't necessarily focus it.
          if (e.target instanceof Element) opener.current = e.target.closest('button')
        }}
      >
        <div className="page-switch">
          <button
            className="icon"
            aria-label="Previous editing page"
            disabled={cover}
            onClick={() => choosePage(index - 1)}
          >
            <ChevronLeft />
          </button>
          <button ref={currentPage} className="current-page" onClick={() => show('pages')}>
            <Layers />
            {cover ? 'Cover' : 'Page ' + (index + 1) + ' of ' + album.pages.length}
          </button>
          <button
            className="icon"
            aria-label="Next editing page"
            disabled={index === album.pages.length - 1}
            onClick={() => choosePage(index + 1)}
          >
            <ChevronRight />
          </button>
          <button className="icon" aria-label="Add page" onClick={() => show('new')}>
            <Plus />
          </button>
        </div>
        <div className="tools">
          <button onClick={() => browse()} aria-label="Add media">
            <Images />
            Media
          </button>
          <button aria-label="Add text" onClick={() => add(lettering('Write a note'))}>
            <Type />
            Text
          </button>
          <button aria-pressed={panel === 'decorations'} onClick={() => show('decorations')}>
            <Sticker />
            Decorate
          </button>
          <button aria-pressed={panel === 'layouts'} onClick={() => show('layouts')}>
            <LayoutTemplate />
            Layouts
          </button>
          <button aria-pressed={panel === 'flowers'} onClick={() => show('flowers')}>
            <Flower2 />
            Flowers
          </button>
          <button aria-pressed={panel === 'page'} onClick={() => show('page')}>
            <NotebookPen />
            {cover ? 'Cover' : 'Page'}
          </button>
        </div>
        <Artboard
          page={p}
          selected={selectedItem}
          trim={cover && album.trim}
          bindingEdge={index >= 0 && index % 2 === 0 ? 'right' : 'left'}
          choose={choose}
          inspect={() => show('item')}
          replace={save}
          addMedia={browse}
          upload={upload}
        />
        {selectedItem && (
          <div className="quick-edit">
            <button className="soft" onClick={() => show('item')}>
              <Settings2 /> Edit {title.toLowerCase()}
            </button>
            <button className="icon" aria-label="Duplicate selected" onClick={copy}>
              <Copy />
            </button>
            <button className="icon" aria-label="Delete selected" onClick={remove}>
              <Trash2 />
            </button>
            <button className="icon" aria-label="Deselect" onClick={() => choose('')}>
              <X />
            </button>
          </div>
        )}
      </div>
      {modal && <div className="sheet-overlay" onClick={() => setSheet(false)} />}
      <aside
        ref={inspector}
        className={'inspector ' + (modal ? 'shown' : '')}
        aria-label="Inspector"
        role={modal ? 'dialog' : undefined}
        aria-modal={modal || undefined}
        inert={!!busy}
      >
        <div className="inspect-head">
          <h2>{title}</h2>
          <button
            className="icon"
            aria-label="Close inspector"
            onClick={() => {
              if (modal) setSheet(false)
              else choose('')
            }}
          >
            <X />
          </button>
        </div>
        <div className="inspect-fields" key={p.id + panel + selected}>
          {panel === 'pages' && modal && list}
          {panel === 'page' && (
            <PageSettings
              page={p}
              cover={cover}
              album={album}
              change={(a: Album, key?: string) => change(a, index, key)}
              setPage={setPage}
              choose={(id) => {
                choose(id)
                show('item')
              }}
              fresh={() => setConfirm('album')}
            />
          )}
          {panel === 'flowers' && (
            <FlowerSettings
              page={p}
              setPage={setPage}
              animals={album.animals}
              setAnimals={(animals) => change({ ...album, animals }, index)}
            />
          )}
          {panel === 'decorations' && <DecorationChoices add={add} />}
          {(panel === 'new' || panel === 'layouts') && (
            <LayoutChoices newPage={panel === 'new'} pick={pick} />
          )}
          {panel === 'item' && selectedItem && (
            <ItemSettings
              item={selectedItem}
              position={slot}
              total={p.items.length}
              save={save}
              shift={layer}
              remove={remove}
              duplicate={copy}
              replaceMedia={() => browse(selected)}
            />
          )}
          {panel === 'page' && !cover && (
            <button className="soft" onClick={() => add(frame(230, 275, 440, 540))}>
              Add empty frame
            </button>
          )}
        </div>
      </aside>
      {(notice || draft.status === 'error') && (
        <div role="alert" className="toast" inert={blocked}>
          {draft.status === 'error' ? (
            <>
              {draft.error} <button onClick={draft.retry}>Retry</button>
            </>
          ) : (
            <>
              {notice}
              <button aria-label="Dismiss" onClick={() => setNotice('')}>
                <X />
              </button>
            </>
          )}
        </div>
      )}
      {busy && (
        <div className="busy" role="status">
          {busy}
        </div>
      )}
      {publishing && <ExportDialog album={album} close={() => setPublishing(false)} />}
      {confirm && (
        <Modal className="confirm" label="Confirm change" onClose={() => setConfirm(undefined)}>
          <h2>
            {confirm === 'album'
              ? 'Start a new album?'
              : confirm === 'blank'
                ? 'Clear this page?'
                : 'Delete this page?'}
          </h2>
          <p>
            {confirm === 'album'
              ? 'This replaces the current draft on this device. Export a copy first if you want to keep it.'
              : 'This removes the contents of this page from the album. You can undo this change.'}
          </p>
          <div>
            <button className="soft" onClick={() => setConfirm(undefined)}>
              Cancel
            </button>
            <button className="primary" onClick={accept}>
              {confirm === 'album' ? 'Start fresh' : confirm === 'blank' ? 'Clear page' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}
    </main>
  )
}
