import { createContext, Fragment, memo, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { parseFlow } from './sketchflow'
import { Drawing } from './Drawing'
import { parseScene } from './scene'
import { api } from './store'
import { Flashcards, Quiz } from './Widgets'

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="ghost small"
      aria-label={label}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* clipboard blocked */ }
      }}
    >
      {copied ? '✓ Copied' : label}
    </button>
  )
}

const textOf = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n)
    : Array.isArray(n) ? n.map(textOf).join('')
    : n && typeof n === 'object' && 'props' in n ? textOf((n.props as { children?: ReactNode }).children) : ''

/** 4-line summary card the study prompt asks for: title, subject line, essence, tags. */
function SummaryCard({ text }: { text: string }) {
  const [title, subject, essence, tags] = text.split('\n').map(l => l.trim()).filter(Boolean)
  return (
    <div className="studycard">
      <div className="sc-title">{title}</div>
      {subject && <div className="sc-subject">{subject}</div>}
      {essence && <div className="sc-essence">{essence}</div>}
      {tags && <div className="sc-tags">{tags}</div>}
    </div>
  )
}

/** Live Tutor whiteboard note: "# title", "- bullets", "->" arrows, *highlight*. Lines write themselves in when `animate`. */
function BoardNote({ text, animate }: { text: string; animate: boolean }) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  const inline = (t: string) => t.replace(/->/g, '→').split(/\*([^*]+)\*/).map((part, i) =>
    i % 2 ? <mark key={i} className="hl">{part}</mark> : <Fragment key={i}>{part}</Fragment>)
  return (
    <div className={`board ${animate ? 'animate' : ''}`}>
      {lines.map((l, i) => l.startsWith('#')
        ? <div key={i} className="b-title">{inline(l.replace(/^#+\s*/, ''))}</div>
        : l.startsWith('- ')
          ? <div key={i} className="b-line"><span className="b-dot">•</span>{inline(l.slice(2))}</div>
          : <div key={i} className="b-line">{inline(l)}</div>)}
    </div>
  )
}

/** Renders a mermaid flowchart; shows the source instead while it is incomplete (streaming) or invalid.
 *  `sketch` draws it hand-drawn on a whiteboard; `animate` traces each stroke as if drawn live. */
/** Hand-drawn boxes and arrows made without mermaid: shown while mermaid loads, and if it can't draw the chart. */
function SketchFlow({ code, animate }: { code: string; animate: boolean }) {
  const flow = parseFlow(code)
  if (!flow) return <pre><code>{code}</code></pre>
  let n = 0
  const delay = () => (animate ? { animationDelay: `${Math.min(n++ * 200, 4000)}ms` } : undefined)
  return (
    <div className={`sflow ${flow.down ? 'down' : ''} ${animate ? 'animate' : ''}`} role="img"
      aria-label={'Flowchart: ' + flow.chains.map(c => c.map(x => x.label).join(' to ')).join('; ')}>
      {flow.chains.map((chain, i) => (
        <div className="sf-chain" key={i}>
          {chain.map((node, k) => (
            <Fragment key={k}>
              {k > 0 && <span className="sf-arrow" style={delay()}>{node.via && <small>{node.via}</small>}{flow.down ? '↓' : '→'}</span>}
              <span className="sf-box" style={delay()}>{node.label}</span>
            </Fragment>
          ))}
        </div>
      ))}
    </div>
  )
}

function Flowchart({ code, sketch = false, animate = false }: { code: string; sketch?: boolean; animate?: boolean }) {
  const id = 'fc' + useId().replace(/[^\w]/g, '')
  const [svg, setSvg] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!svg || !animate || !ref.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let n = 0
    for (const el of ref.current.querySelectorAll<SVGGeometryElement>('path, line, polyline, polygon, rect, ellipse, circle')) {
      const len = el.getTotalLength?.() || 0
      if (!len) continue
      el.style.strokeDasharray = `${len}`
      el.style.strokeDashoffset = `${len}`
      el.style.animation = `draw .8s ease-out ${Math.min(n++ * 45, 4000)}ms forwards`
    }
    ref.current.querySelectorAll<HTMLElement | SVGElement>('foreignObject, text').forEach((el, i) =>
      el.style.animation = `ink .5s ease-out ${Math.min(300 + i * 250, 4500)}ms both`)
  }, [svg, animate])
  useEffect(() => {
    let live = true
    const t = setTimeout(async () => { // debounce: the code changes on every streamed token
      try {
        const { default: mermaid } = await import('mermaid') // loaded only when a flowchart appears
        const dark = document.documentElement.dataset.theme !== 'light'
        if (sketch) await document.fonts?.load('20px Kalam') // mermaid measures label sizes: the font must be ready
        mermaid.initialize(sketch
          ? { startOnLoad: false, securityLevel: 'strict', look: 'handDrawn', theme: 'neutral', themeVariables: { fontFamily: 'Kalam, cursive', fontSize: '18px' } }
          : { startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default' })
        if (!(await mermaid.parse(code, { suppressErrors: true }))) { if (live) setSvg(''); return }
        const out = await mermaid.render(id, code)
        if (live) setSvg(out.svg)
      } catch { if (live) setSvg('') }
    }, 400)
    return () => { live = false; clearTimeout(t) }
  }, [code, id, sketch])
  return svg
    // securityLevel 'strict' makes mermaid sanitize the SVG (DOMPurify) and disable click handlers.
    ? <div ref={ref} className="fc-wrap" role="img" aria-label="Flowchart" dangerouslySetInnerHTML={{ __html: svg }} />
    : <SketchFlow code={code} animate={animate} />
}

/** Where the lesson happens; a fresh reply starts the trip there (App listens for "xplnr-scene"). */
function SceneChip({ src, animate }: { src: string; animate: boolean }) {
  const scene = parseScene(src)
  // a block the app added when saving (guessed trip, already travelled) must not start the trip again
  useEffect(() => { if (scene && animate && !src.includes('"guessed"')) window.dispatchEvent(new CustomEvent('xplnr-scene', { detail: scene })) }, [src, animate]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!scene) return null
  const label = scene.label.replace(/(^|\s)-(\d{1,5})\b/, '$1$2 BC') // -2560 → 2560 BC
  const text = scene.travel === 'time' ? `🕰️ Time machine → ${label}` : scene.travel === 'place' ? `✈️ Travel machine → ${label}` : `🌍 ${label || scene.env}`
  return <p className="scene-chip">{text}</p>
}

interface Pic { src: string; width: number; height: number; title: string; description?: string; page: string; file: string }
/** A real, freely licensed picture: the AI names a Wikipedia article, the server finds its Commons picture. */
function PicAnswer({ q }: { q: string }) {
  const [pic, setPic] = useState<Pic | null | undefined>()
  useEffect(() => {
    let live = true
    setPic(undefined)
    const t = setTimeout(async () => { // debounce: the title streams in token by token
      try {
        const res = await api('/api/image?q=' + encodeURIComponent(q))
        if (live) setPic(res.ok ? await res.json() as Pic : null)
      } catch { if (live) setPic(null) }
    }, 600)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  if (pic === null || !q) return null
  if (!pic) return <div className="pic-answer loading" aria-label="Loading picture" />
  return (
    <figure className="pic-answer">
      <img src={pic.src} width={pic.width} height={pic.height} alt={pic.description ? `${pic.title}: ${pic.description}` : pic.title} loading="lazy" referrerPolicy="no-referrer" />
      <figcaption>
        <b>{pic.title}</b>{pic.description ? ` · ${pic.description}` : ''}<br />
        <small>Picture: <a href={pic.file} target="_blank" rel="noopener noreferrer nofollow">Wikimedia Commons</a> (free licence) · <a href={pic.page} target="_blank" rel="noopener noreferrer nofollow">Wikipedia</a></small>
      </figcaption>
    </figure>
  )
}

// Stable renderers (read options from context) so streaming re-renders keep drawings and animations mounted.
const MdOptions = createContext({ tutor: false, animate: false, live: false })
const COMPONENTS: Components = {
  a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>,
  pre: function Pre({ children }) {
    const { tutor, animate, live } = useContext(MdOptions)
    const code = (children as { props?: { className?: string; children?: ReactNode } })?.props
    const lang = /language-([\w+#-]+)/.exec(code?.className ?? '')?.[1] ?? 'code'
    const src = textOf(code?.children).replace(/\n$/, '')
    if (lang === 'scene' || (lang === 'json' && /"env"/.test(src) && parseScene(src))) return <SceneChip src={src} animate={animate} /> // the model sometimes labels it json
    if (lang === 'image') return <PicAnswer q={src.trim().slice(0, 80)} />
    if (lang === 'card') return <SummaryCard text={src} />
    if (lang === 'board') return <BoardNote text={src} animate={animate} />
    if (lang === 'drawing' || (tutor && lang === 'svg')) return <Drawing src={src} animate={animate} live={live} />
    if (lang === 'quiz') return <Quiz src={src} live={live} />
    if (lang === 'flashcards') return <Flashcards src={src} live={live} />
    if (tutor && lang === 'mermaid') return <div className="board sketch"><Flowchart code={src} sketch animate={animate} /></div>
    return (
      <div className="codeblock">
        <div className="codebar"><span>{lang === 'mermaid' ? 'flowchart' : lang}</span><CopyButton text={src} label="Copy code" /></div>
        {lang === 'mermaid' ? <Flowchart code={src} /> : <pre>{children}</pre>}
      </div>
    )
  },
}

// react-markdown escapes raw HTML by default, so model output cannot inject markup.
// `live`: the answer is still streaming (widgets wait for complete JSON).
export const Markdown = memo(function Markdown({ text, tutor = false, animate = false, live = false }: { text: string; tutor?: boolean; animate?: boolean; live?: boolean }) {
  const opts = useMemo(() => ({ tutor, animate, live }), [tutor, animate, live])
  return (
    <div className={`md ${tutor ? 'tutor' : ''}`}>
      <MdOptions.Provider value={opts}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>{text}</ReactMarkdown>
      </MdOptions.Provider>
    </div>
  )
})
