import { DurableObject } from 'cloudflare:workers'

// A live 3D classroom per region ("server"): who is online, raised hands, reactions and quick phrases.
// Students may be children talking to strangers, so there is no free text or voice: only the fixed set below.
import { classMessage, MAX_IN_CLASS, type Gender, type State } from './class-core'
export { SERVERS, type Server } from './class-core'

type Seat = { id: string; name: string; state: State; last: number; gender: Gender }
const MIN_GAP_MS = 700 // per student: at most ~1 message a second

export class ClassRoom extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    const name = request.headers.get('x-class-name') ?? ''
    if (request.headers.get('upgrade') !== 'websocket' || !/^[a-z0-9_]{3,20}$/.test(name)) return new Response('Bad request', { status: 400 })
    if (this.ctx.getWebSockets().length >= MAX_IN_CLASS) return new Response('This class is full. Try the other server.', { status: 503 })
    const { 0: client, 1: server } = new WebSocketPair()
    // a random id per visit: classmates never learn anything but the username shown on the name tag
    const g = request.headers.get('x-class-gender')
    const seat: Seat = { id: crypto.randomUUID().slice(0, 8), name, state: 'idle', last: 0, gender: g === 'male' || g === 'female' ? g : null }
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment(seat)
    server.send(JSON.stringify({ t: 'you', id: seat.id, server: request.headers.get('x-class-server') === 'india' ? 'india' : 'west' }))
    this.roster()
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const seat = ws.deserializeAttachment() as Seat
    const now = Date.now()
    if (now - seat.last < MIN_GAP_MS) return
    const m = classMessage(raw)
    if (!m) return
    seat.last = now
    ws.serializeAttachment(seat)
    if ('state' in m) {
      if (m.state === seat.state) return
      seat.state = m.state; ws.serializeAttachment(seat); this.roster()
    } else this.broadcast({ t: 'say', id: seat.id, text: m.say })
  }

  async webSocketClose(ws: WebSocket) { ws.close(); this.roster(ws) }
  async webSocketError(ws: WebSocket) { this.roster(ws) }

  private roster(gone?: WebSocket) {
    const members = this.ctx.getWebSockets().filter(w => w !== gone).map(w => w.deserializeAttachment() as Seat)
      .map(({ id, name, state, gender }) => ({ id, name, state, gender }))
    this.broadcast({ t: 'roster', members }, gone)
  }
  private broadcast(msg: unknown, skip?: WebSocket) {
    const text = JSON.stringify(msg)
    for (const w of this.ctx.getWebSockets()) if (w !== skip) try { w.send(text) } catch { /* closing */ }
  }
}
