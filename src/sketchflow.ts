// Reads simple mermaid flowcharts so the app can draw them itself when mermaid can't
// (its download failed, or the AI wrote syntax mermaid rejects).
// shortcut: handles nodes, labels and arrows only (no subgraphs/styles); enough for the short charts the AI is asked for.

export type Flow = { down: boolean; chains: { label: string; via?: string }[][] }

const NODE = /(\w+)\s*(?:\[\[|\[\(|\(\[|\(\(|\[|\(|\{\{|\{)\s*(?:"([^"]*)"|([^\])}"]*?))\s*(?:\]\]|\)\]|\]\)|\)\)|\]|\)|\}\}|\})/g
const ARROW = /\s*(?:--+>|==+>|-\.+->|---+|-->)\s*(?:\|"?([^|"]*)"?\|)?\s*/

export function parseFlow(code: string): Flow | null {
  const lines = code.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('%%'))
  const head = /^(?:flowchart|graph)\s*(\w*)/i.exec(lines[0] ?? '')
  if (head) lines.shift()
  const labels = new Map<string, string>()
  const edges: [string, string, string?][] = []
  for (const line of lines) {
    if (/^(subgraph|end|style|classDef|class|click|linkStyle)\b/.test(line)) continue
    const plain = line.replace(NODE, (_, id: string, quoted?: string, bare?: string) => { labels.set(id, (quoted ?? bare ?? '').trim() || id); return id })
      .replace(/--\s*([^->|][^->]*?)\s*-->/g, '-->|$1|') // "A -- text --> B" → "A -->|text| B"
    const parts = plain.split(ARROW) // [node, label?, node, label?, node…]
    const ids = parts.filter((_, i) => i % 2 === 0).map(p => p.trim().split(/[\s;&]/)[0]).filter(Boolean)
    ids.forEach(id => { if (!labels.has(id)) labels.set(id, id) })
    for (let i = 0; i + 1 < ids.length; i++) edges.push([ids[i], ids[i + 1], parts[i * 2 + 1]?.trim() || undefined])
  }
  if (!labels.size) return null
  // Follow-on arrows (A→B, B→C) join into one chain; any other arrow starts a new row.
  const chains: { id: string; via?: string }[][] = []
  for (const [from, to, via] of edges) {
    const last = chains.at(-1)
    if (last?.at(-1)?.id === from) last.push({ id: to, via })
    else chains.push([{ id: from }, { id: to, via }])
  }
  const used = new Set(edges.flat())
  for (const id of labels.keys()) if (!used.has(id)) chains.push([{ id }])
  return {
    down: /^(TD|TB|BT)$/i.test(head?.[1] || 'TD'),
    chains: chains.map(c => c.map(({ id, via }) => ({ label: labels.get(id)!, via }))),
  }
}
