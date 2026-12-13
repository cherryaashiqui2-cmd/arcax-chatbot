import type { Attachments } from './store'

export const ACCEPT = 'image/*,.pdf,.txt,.md,.csv,.json,.html,.css,.js,.ts,.py,.java,.c,.cpp,.xml'
export const MAX_IMAGES = 3
export const MAX_FILES = 3
export const MAX_FILE_TEXT = 15000 // characters across all files, to stay inside the free AI limits

/** Downscales a photo to at most 1024 px and returns a JPEG data URL (~100-200 KB). */
async function imageToDataUrl(file: File): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return canvas.toDataURL('image/jpeg', 0.75)
}

async function pdfToText(file: File): Promise<string> {
  const [pdfjs, { default: workerUrl }] = await Promise.all([ // loaded only when a PDF is attached
    import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  let text = ''
  for (let i = 1; i <= pdf.numPages && text.length < MAX_FILE_TEXT; i++) {
    const page = await (await pdf.getPage(i)).getTextContent()
    text += page.items.map(it => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join('') + '\n\n'
  }
  return text
}

/** Adds the picked files to `current`. Returns the new attachments, or an error message for the user. */
export async function addFiles(current: Attachments, picked: File[]): Promise<Attachments | string> {
  const images = [...(current.images ?? [])]
  const files = [...(current.files ?? [])]
  for (const f of picked) {
    if (f.type.startsWith('image/')) {
      if (images.length >= MAX_IMAGES) return `You can attach up to ${MAX_IMAGES} pictures.`
      try { images.push(await imageToDataUrl(f)) } catch { return `Couldn't open the picture "${f.name}".` }
      continue
    }
    if (files.length >= MAX_FILES) return `You can attach up to ${MAX_FILES} files.`
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    if (!isPdf && !ACCEPT.split(',').some(ext => ext.startsWith('.') && f.name.toLowerCase().endsWith(ext)))
      return `"${f.name}" isn't supported. Try a PDF, a text file or a picture.`
    let text: string
    try { text = isPdf ? await pdfToText(f) : await f.text() } catch { return `Couldn't read "${f.name}".` }
    text = text.replace(/[ \t]+\n/g, '\n').trim()
    if (!text) return isPdf ? `"${f.name}" has no readable text (it may be a scanned PDF). Attach a photo of the page instead.` : `"${f.name}" is empty.`
    const room = MAX_FILE_TEXT - files.reduce((n, x) => n + x.text.length, 0)
    if (room <= 0) return 'The attached files are already at the size limit.'
    files.push({ name: f.name, text: text.length > room ? text.slice(0, room) + '\n[…rest of the file cut to fit the limit]' : text })
  }
  return { images, files }
}
