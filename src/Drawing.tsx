import { useEffect, useRef, useState } from 'react'
import Robot from './Robot'

const NS = 'http://www.w3.org/2000/svg'

// The AI's diagram is untrusted: only plain shapes, text and safe presentation attributes are copied over.
const TAGS = new Set(['svg', 'g', 'path', 'line', 'circle', 'ellipse', 'rect', 'polyline', 'polygon', 'text', 'tspan'])
const ATTRS = new Set(['viewBox', 'd', 'x', 'y', 'dx', 'dy', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'fill-opacity',
  'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'transform'])
const SAFE_VALUE = /^[\w\s.,#%()+-]*$/ // numbers, path data, colours, simple transforms; no url(), quotes or markup
const MAX_NODES = 120

/** Rebuilds the AI's SVG from allowed elements only. Null when it is not a usable drawing. */
export function cleanSvg(src: string): SVGSVGElement | null {
  const doc = new DOMParser().parseFromString(src.trim(), 'image/svg+xml')
  const root = doc.documentElement
  if (root.nodeName !== 'svg' || doc.querySelector('parsererror')) return null
  let count = 0
  const copy = (el: Element): SVGElement | null => {
    if (!TAGS.has(el.nodeName) || ++count > MAX_NODES) return null
    const out = document.createElementNS(NS, el.nodeName) as SVGElement
    for (const a of Array.from(el.attributes)) {
      if (!ATTRS.has(a.name) || !SAFE_VALUE.test(a.value) || /url|script|expression/i.test(a.value)) continue
      if (a.name === 'transform' && !/^((translate|rotate|scale)\([\d\s.,-]+\)\s*)+$/.test(a.value)) continue
      out.setAttribute(a.name, a.value)
    }
    for (const c of Array.from(el.childNodes)) {
      if (c.nodeType === Node.TEXT_NODE && (el.nodeName === 'text' || el.nodeName === 'tspan')) out.append(c.textContent!.slice(0, 60))
      else if (c.nodeType === Node.ELEMENT_NODE) { const k = copy(c as Element); if (k) out.append(k) }
    }
    return out
  }
  const svg = copy(root) as SVGSVGElement | null
  if (!svg) return null
  if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${parseFloat(root.getAttribute('width') ?? '') || 400} ${parseFloat(root.getAttribute('height') ?? '') || 300}`)
  svg.removeAttribute('width'); svg.removeAttribute('height')
  svg.setAttribute('role', 'img')
  return svg
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Traces every shape in order with a pen, then writes the labels. Resolves when done or stopped. */
async function drawWithPen(svg: SVGSVGElement, pen: SVGGElement, stopped: () => boolean) {
  const shapes = Array.from(svg.querySelectorAll<SVGGeometryElement>(':is(path, line, circle, ellipse, rect, polyline, polygon):not(.pen *)'))
  const texts = Array.from(svg.querySelectorAll<SVGTextElement>('text'))
  const lengths = shapes.map(s => { try { return s.getTotalLength() } catch { return 0 } })
  shapes.forEach((s, i) => { s.style.strokeDasharray = `${lengths[i]}`; s.style.strokeDashoffset = `${lengths[i]}`; s.style.fillOpacity = '0' })
  texts.forEach(t => (t.style.opacity = '0'))
  const total = lengths.reduce((a, b) => a + b, 0) || 1
  const speed = total / Math.min(14000, Math.max(5000, shapes.length * 450)) // units per ms: 5-14 s for the whole drawing
  const toBoard = (el: SVGGraphicsElement, x: number, y: number) => {
    const m = el.getCTM(), b = svg.getCTM()
    if (!m || !b) return { x, y }
    return new DOMPoint(x, y).matrixTransform(m).matrixTransform(b.inverse())
  }
  const movePen = (p: { x: number; y: number }) => pen.setAttribute('transform', `translate(${p.x} ${p.y})`)
  pen.style.opacity = '1'
  for (const [i, s] of shapes.entries()) {
    const len = lengths[i], ms = Math.max(160, len / speed), t0 = performance.now()
    await new Promise<void>(done => {
      const step = (t: number) => {
        if (stopped()) return done()
        const k = Math.min(1, (t - t0) / ms)
        s.style.strokeDashoffset = `${len * (1 - k)}`
        try { const q = s.getPointAtLength(len * k); movePen(toBoard(s, q.x, q.y)) } catch { /* zero-length shape */ }
        if (k < 1) requestAnimationFrame(step); else done()
      }
      requestAnimationFrame(step)
    })
    s.style.transition = 'fill-opacity .4s'; s.style.fillOpacity = ''
    if (stopped()) break
  }
  for (const t of texts) { // labels are written last, pen hopping to each
    if (stopped()) break
    const b = t.getBBox(); movePen(toBoard(t, b.x, b.y + b.height))
    t.style.transition = 'opacity .35s, clip-path .5s'; t.style.opacity = '1'
    await wait(380)
  }
  shapes.forEach(s => { s.style.strokeDasharray = ''; s.style.strokeDashoffset = '' })
  texts.forEach(t => (t.style.opacity = ''))
  pen.style.opacity = '0'
}

/** A pen icon (tip at 0,0) drawn on top of the diagram. */
function makePen(svg: SVGSVGElement) {
  const vb = svg.viewBox.baseVal, k = Math.max(vb.width, vb.height) / 400 || 1
  const g = document.createElementNS(NS, 'g') as SVGGElement
  g.setAttribute('class', 'pen'); g.setAttribute('aria-hidden', 'true')
  const inner = document.createElementNS(NS, 'g')
  inner.setAttribute('transform', `scale(${k * 1.4}) rotate(-35)`)
  inner.innerHTML = '<rect x="-3" y="-34" width="6" height="26" rx="2" fill="#7c5cff"/><rect x="-3" y="-38" width="6" height="5" rx="1.5" fill="#ffb547"/><path d="M-3 -8 L3 -8 L0 0 Z" fill="#22d3ee"/>'
  g.append(inner); svg.append(g)
  return g
}

/** Live Tutor diagram: the robot turns to the board and draws it with a pen, then turns back. */
export function Drawing({ src, animate, live }: { src: string; animate: boolean; live: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [drawing, setDrawing] = useState(false)
  const complete = /<\/svg>\s*$/.test(src.trim())
  const [bad, setBad] = useState(false)

  useEffect(() => {
    if (!complete || !box.current) return
    const svg = cleanSvg(src)
    if (!svg) { setBad(true); return }
    box.current.replaceChildren(svg)
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!animate || calm) return
    let stop = false
    const pen = makePen(svg)
    setDrawing(true)
    box.current.scrollIntoView({ behavior: 'smooth', block: 'center' }) // bring the board into view so the student sees it drawn
    window.dispatchEvent(new CustomEvent('xplnr-drawing', { detail: true }))
    void drawWithPen(svg, pen, () => stop).finally(() => {
      pen.remove()
      if (!stop) setDrawing(false)
      window.dispatchEvent(new CustomEvent('xplnr-drawing', { detail: false }))
    })
    return () => { stop = true }
  }, [src, complete, animate])

  if (bad) return null
  return (
    <figure className={`board drawing ${drawing ? 'is-drawing' : ''}`}>
      {!complete && <p className="muted drawing-wait">{live ? '✏️ Getting ready to draw…' : 'This drawing is incomplete.'}</p>}
      <div ref={box} className="drawing-svg" />
      {animate && (drawing || !complete) && (
        <div className="board-robot" aria-hidden="true">
          <Robot state="drawing" size={210} board={false} interactive={false} label="Robot drawing on the board" />
        </div>
      )}
    </figure>
  )
}
