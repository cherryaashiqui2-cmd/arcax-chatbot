import { DurableObject } from 'cloudflare:workers'

// One shared record of which AI providers are used up and until when, so no request wastes time on them.
export class ProviderLimits extends DurableObject {
  async get(): Promise<Record<string, number>> {
    const now = Date.now(), all = await this.ctx.storage.list<number>()
    return Object.fromEntries([...all].filter(([, until]) => until > now))
  }
  async block(group: string, until: number): Promise<void> {
    if (until > ((await this.ctx.storage.get<number>(group)) ?? 0)) await this.ctx.storage.put(group, until)
  }
}
