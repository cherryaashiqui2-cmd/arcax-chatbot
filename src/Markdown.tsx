import { memo, useState, type ReactNode } from 'react'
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
            return (
              <div className="codeblock">
                <div className="codebar"><span>{lang}</span><CopyButton text={textOf(code?.children).replace(/\n$/, '')} label="Copy code" /></div>
                <pre>{children}</pre>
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
