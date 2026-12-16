// /api/friends: friend requests, friends-only private chat, class invites, block and report.
// Each account's own store holds its side; every action updates both sides here.
import type { UserStore } from './accounts'
import { USERNAME } from './auth-core'
import { ACTIONS, MAX_FRIENDS, refuseMessage, type FriendAction } from './friends-core'
import { rateLimited } from '../shared/chat-core'

type Env = { USERS: DurableObjectNamespace<UserStore> }
type Me = { username: string; store: DurableObjectStub<UserStore> }
const json = (status: number, data: unknown) => new Response(JSON.stringify(status < 300 ? data : { error: data }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const storeOf = (env: Env, name: string) => env.USERS.get(env.USERS.idFromName(name))
export const reportsStore = (env: Env) => storeOf(env, '#reports') // not a valid username, so no account can own it

export async function friends(request: Request, env: Env, me: Me, url: URL): Promise<Response> {
  if (request.method === 'GET' && url.pathname === '/api/friends') {
    const info = await me.store.friendsInfo()
    const online = await Promise.all(info.people.map(p => p.state === 'friend' ? storeOf(env, p.name).online().catch(() => false) : false))
    return json(200, { ...info, people: info.people.map((p, i) => ({ ...p, online: online[i] })) })
  }
  if (request.method === 'GET' && url.pathname === '/api/friends/messages') {
    const peer = url.searchParams.get('with') ?? ''
    if (!USERNAME.test(peer)) return json(400, 'Unknown user.')
    return json(200, await me.store.dms(peer))
  }
  if (request.method !== 'POST' || url.pathname !== '/api/friends') return json(404, 'Not found')

  const body = await request.json().catch(() => null) as { action?: unknown; name?: unknown; text?: unknown; server?: unknown; reason?: unknown } | null
  const action = body?.action as FriendAction, name = typeof body?.name === 'string' ? body.name.trim().toLowerCase() : ''
  if (!ACTIONS.includes(action) || !USERNAME.test(name)) return json(400, 'Unknown user.')
  if (name === me.username) return json(400, 'That’s you!')
  if (rateLimited(`${action === 'typing' ? 'typing' : 'friend'}:${me.username}`, action === 'message' ? 20 : 30)) return json(429, 'Slow down a little, then try again.')
  const them = storeOf(env, name)
  const [mine, theirs] = await Promise.all([me.store.friendState(name), them.friendState(me.username)])
  const friends = mine === 'friend' && theirs === 'friend'

  const res = await act()
  // tell the other person's open app straight away; after a block only a silent list refresh (the next poll would show the same)
  const quiet = ['block', 'report', 'unblock'].includes(action)
  if (res.ok) await them.notify(quiet ? { t: 'friends' } : { t: action === 'message' ? 'dm' : action === 'typing' ? 'typing' : 'friends', from: me.username }).catch(() => {})
  // and my own other tabs/devices, so their lists stay in step
  if (res.ok && action !== 'typing') await me.store.notify({ t: action === 'message' ? 'dm' : 'friends', from: name }).catch(() => {})
  return res

  async function act(): Promise<Response> {
  switch (action) {
    case 'request': {
      if (mine === 'friend') return json(200, { state: 'friend' })
      if (mine === 'blocked') return json(400, 'Unblock them first.')
      // a blocked sender can't tell they are blocked: the request just stays pending on their side
      if (!(await them.exists())) return json(404, 'No one has that username.')
      if ((await me.store.friendCount()) >= MAX_FRIENDS) return json(400, `You can have up to ${MAX_FRIENDS} friends and requests.`)
      if (theirs === 'blocked') { await me.store.setFriend(name, 'outgoing'); return json(200, { state: 'outgoing' }) }
      if (mine === 'incoming' || theirs === 'outgoing') { // they already asked: become friends
        await Promise.all([me.store.setFriend(name, 'friend'), them.setFriend(me.username, 'friend')]); return json(200, { state: 'friend' })
      }
      if ((await them.friendCount()) >= MAX_FRIENDS) return json(400, 'They can’t take more friend requests right now.')
      await Promise.all([me.store.setFriend(name, 'outgoing'), them.setFriend(me.username, 'incoming')])
      return json(200, { state: 'outgoing' })
    }
    case 'accept':
      if (mine !== 'incoming') return json(400, 'There is no request from them.')
      if (theirs !== 'outgoing') { await me.store.setFriend(name, null); return json(400, 'That request was cancelled.') }
      await Promise.all([me.store.setFriend(name, 'friend'), them.setFriend(me.username, 'friend')])
      return json(200, { state: 'friend' })
    case 'decline': case 'remove':
      await Promise.all([me.store.setFriend(name, null), theirs !== 'blocked' && them.setFriend(me.username, null)])
      return json(200, { state: null })
    case 'block': case 'report':
      await Promise.all([me.store.setFriend(name, 'blocked'), theirs !== 'blocked' && them.setFriend(me.username, null)])
      if (action === 'report') {
        const reason = typeof body?.reason === 'string' ? body.reason.slice(0, 300) : ''
        // the recent messages they sent are kept as evidence for whoever reviews reports
        const recent = (await me.store.dms(name)).slice(-20).map(m => ({ from: m.mine ? me.username : name, text: m.text, at: m.at }))
        await reportsStore(env).addReport({ reporter: me.username, reported: name, reason, recent })
      }
      return json(200, { state: 'blocked' })
    case 'unblock':
      if (mine === 'blocked') await me.store.setFriend(name, null)
      return json(200, { state: null })
    case 'message': {
      if (!friends) return json(403, 'You can only message friends.')
      const text = typeof body?.text === 'string' ? body.text.trim() : ''
      const why = refuseMessage(text)
      if (why) return json(400, why)
      await Promise.all([me.store.addDm(name, true, text), them.addDm(me.username, false, text)])
      return json(200, { ok: true })
    }
    case 'typing':
      return friends ? json(200, { ok: true }) : json(403, 'You can only message friends.')
    case 'invite': {
      if (!friends) return json(403, 'You can only invite friends.')
      const server = body?.server === 'india' || body?.server === 'west' ? body.server : null
      if (!server) return json(400, 'Join a class first.')
      await them.addInvite(me.username, server)
      return json(200, { ok: true })
    }
  }
}
}
