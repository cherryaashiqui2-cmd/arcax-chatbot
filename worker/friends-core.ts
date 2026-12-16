// Friends and private chat rules. Students may be children, so typed chat is friends-only (both sides
// accepted), and messages that share contact details, links or rude words are refused.

export const MAX_FRIENDS = 100 // friends + pending requests
export const MAX_DM_CHARS = 300
export const INVITE_MS = 15 * 60_000 // a class invite stays open this long
export type FriendState = 'friend' | 'incoming' | 'outgoing' | 'blocked'
export type FriendAction = 'request' | 'accept' | 'decline' | 'remove' | 'block' | 'unblock' | 'report' | 'message' | 'invite' | 'typing'
export const ACTIONS: FriendAction[] = ['request', 'accept', 'decline', 'remove', 'block', 'unblock', 'report', 'message', 'invite', 'typing']

// shortcut: a small word list, not a full moderation service; add words or a moderation API if reports show misses
const RUDE = ['fuck', 'fuk', 'fck', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'cunt', 'slut', 'whore', 'pussy', 'porn', 'sex', 'sexy', 'nude', 'nudes', 'boobs',
  'rape', 'kill yourself', 'kys', 'retard', 'idiot', 'stupid', 'loser', 'ugly', 'hate you', 'chutiya', 'chutiye', 'madarchod', 'behenchod', 'bhenchod',
  'gandu', 'randi', 'harami', 'kamina', 'saala', 'sala', 'bsdk', 'lund', 'lavda', 'lauda', 'pagal', 'dengey', 'lanja', 'puka', 'modda', 'kojja']
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' }
const plain = (t: string) => t.toLowerCase().replace(/[013457@$!]/g, c => LEET[c]).replace(/(.)\1+/g, '$1') // "fuuuck" -> "fuck" (the word list is compared the same way)
  .replace(/\b(?:[a-z][\s.*_-]+){2,}[a-z]\b/g, m => m.replace(/[^a-z]/g, '')) // "f u c k" -> "fuck"

/** Why a private message can't be sent, or null when it is fine. */
export function refuseMessage(text: string): string | null {
  const t = text.trim()
  if (!t) return 'Type a message first.'
  if (t.length > MAX_DM_CHARS) return `Keep messages under ${MAX_DM_CHARS} characters.`
  if (/(\d[\s\-().+]*){7,}/.test(t)) return 'For your safety, phone numbers and long numbers can’t be shared here.'
  if (/\S+@\S+\.\S+|https?:|www\.|\b[\w-]+\.(com|in|net|org|io|me|gg|app|xyz|co|ly|link)\b/i.test(t)) return 'For your safety, links and emails can’t be shared here.'
  if (/@\w{3,}|\b(insta(gram)?|snap(chat)?|whats ?app|telegram|discord|facebook|fb|my (phone|number|address|house|home)|where do you live)\b/i.test(t))
    return 'For your safety, don’t share social media, phone numbers or where you live.'
  const p = plain(t), spaced = ' ' + p.replace(/[^a-zऀ-෿ ]+/g, ' ').replace(/\s+/g, ' ') + ' '
  if (RUDE.map(w => w.replace(/(.)\1+/g, '$1')).some(w => spaced.includes(' ' + w + ' ') || (w.length >= 6 && p.replace(/[^a-z]/g, '').includes(w)))) return 'Please keep it kind: that message has words that aren’t allowed.'
  return null
}
