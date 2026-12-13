import { memo, useEffect, useId, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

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

/** Renders a mermaid flowchart; shows the source instead while it is incomplete (streaming) or invalid. */
function Flowchart({ code }: { code: string }) {
  const id = 'fc' + useId().replace(/[^\w]/g, '')
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let live = true
    const t = setTimeout(async () => { // debounce: the code changes on every streamed token
      try {
        const { default: mermaid } = await import('mermaid') // loaded only when a flowchart appears
        const dark = document.documentElement.dataset.theme !== 'light'
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default' })
        if (!(await mermaid.parse(code, { suppressErrors: true }))) { if (live) setSvg(''); return }
        const out = await mermaid.render(id, code)
        if (live) setSvg(out.svg)
      } catch { if (live) setSvg('') }
    }, 400)
    return () => { live = false; clearTimeout(t) }
  }, [code, id])
  return svg
    // securityLevel 'strict' makes mermaid sanitize the SVG (DOMPurify) and disable click handlers.
    ? <div className="fc-wrap" role="img" aria-label="Flowchart" dangerouslySetInnerHTML={{ __html: svg }} />
    : <pre><code>{code}</code></pre>
}

// react-markdown escapes raw HTML by default, so model output cannot inject markup.
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>,
          pre: ({ children }) => {
            const code = (children as { props?: { className?: string; children?: ReactNode } })?.props
            const lang = /language-([\w+#-]+)/.exec(code?.className ?? '')?.[1] ?? 'code'
            const src = textOf(code?.children).replace(/\n$/, '')
            if (lang === 'card') return <SummaryCard text={src} />
            return (
              <div className="codeblock">
                <div className="codebar"><span>{lang === 'mermaid' ? 'flowchart' : lang}</span><CopyButton text={src} label="Copy code" /></div>
                {lang === 'mermaid' ? <Flowchart code={src} /> : <pre>{children}</pre>}
              </div>
            )
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
})
