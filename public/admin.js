// Reads /api/admin/reports with the admin token. Everything is shown as text (reports hold user-written words).
const $ = id => document.getElementById(id)
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e }
$('f').addEventListener('submit', async ev => {
  ev.preventDefault(); $('s').textContent = 'Loading…'; $('list').replaceChildren()
  const r = await fetch('/api/admin/reports', { headers: { authorization: 'Bearer ' + $('t').value.trim() } }).catch(() => null)
  if (!r || !r.ok) { $('s').textContent = r?.status === 403 ? 'Wrong token, or ADMIN_TOKEN is not set on the server.' : 'Could not load reports.'; return }
  const reports = await r.json()
  $('s').textContent = reports.length ? `${reports.length} report(s), newest first.` : 'No reports. 🎉'
  for (const x of reports) {
    const box = el('div', 'r')
    box.append(el('div', 'm', `#${x.id} · ${new Date(x.at).toLocaleString()}`))
    box.append(el('div', '', `${x.reporter} reported ${x.reported}: “${x.reason || 'no reason given'}”`))
    if (x.recent?.length) box.append(el('pre', '', x.recent.map(m => `${new Date(m.at).toLocaleString()}  ${m.from}: ${m.text}`).join('\n')))
    $('list').append(box)
  }
})
