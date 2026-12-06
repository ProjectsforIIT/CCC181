export const maxBytes = 10_000_000
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const decoder = new TextDecoder()
const sniff = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length))

export async function boundedBody(stream: ReadableStream<Uint8Array> | null, limit: number) {
  if (!stream) return new Uint8Array()
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) {
        void reader.cancel().catch(() => {})
        throw new RangeError('Payload too large')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const body = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

async function wordPackage(bytes: Uint8Array) {
  if (bytes.length < 22 || sniff(bytes, 0, 4) !== 'PK\x03\x04') return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (offset: number) => view.getUint16(offset, true)
  const u32 = (offset: number) => view.getUint32(offset, true)
  let end = bytes.length - 22
  const minimum = Math.max(0, end - 65535)
  while (end >= minimum && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--
  if (end < minimum || u16(end + 4) || u16(end + 6)) return false
  const count = u16(end + 10)
  const start = u32(end + 16)
  if (count !== u16(end + 8) || start + u32(end + 12) !== end) return false
  let cursor = start
  let definition: Uint8Array | undefined
  const names = new Set<string>()
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50 || (u16(cursor + 8) & 1)) return false
    const length = u16(cursor + 28)
    const next = cursor + 46 + length + u16(cursor + 30) + u16(cursor + 32)
    if (next > end) return false
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + length)
    const name = decoder.decode(nameBytes)
    const local = u32(cursor + 42)
    const size = u32(cursor + 20)
    if (local + 30 > start || u32(local) !== 0x04034b50 || u16(local + 26) !== length ||
      local + 30 + length > start || !nameBytes.every((byte, index) => bytes[local + 30 + index] === byte)) return false
    const payload = local + 30 + length + u16(local + 28)
    if (payload + size > start || names.has(name) || name.includes('\\') || name.startsWith('/') ||
      name.split('/').includes('..') || name.toLowerCase().endsWith('/vbaproject.bin')) return false
    names.add(name)
    if (name === '[Content_Types].xml') {
      const method = u16(cursor + 10)
      if (u32(cursor + 24) > 65536 || method !== u16(local + 8)) return false
      if (method === 0) {
        if (size > 65536) return false
        definition = bytes.subarray(payload, payload + size)
      } else if (method === 8) {
        try {
          definition = await boundedBody(new Blob([bytes.slice(payload, payload + size)]).stream()
            .pipeThrough(new DecompressionStream('deflate-raw')), 65536)
        } catch {
          return false
        }
      } else return false
    }
    cursor = next
  }
  if (!definition || cursor !== end || !names.has('word/document.xml') || !names.has('_rels/.rels')) return false
  const manifest = decoder.decode(definition)
  return /<Override\b(?=[^>]*\bPartName=["']\/word\/document\.xml["'])(?=[^>]*\bContentType=["']application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml["'])[^>]*>/u.test(manifest)
}

export async function validatedType(bytes: Uint8Array, claimed: string, name: string) {
  if (bytes.length === 0 || bytes.length > maxBytes || !name.trim() || name.length > 200 ||
    /[/\\\p{Cc}]/u.test(name)) return false
  const extension = name.split('.').pop()?.toLowerCase()
  switch (claimed) {
    case 'application/pdf':
      return extension === 'pdf' && /^%PDF-[12]\.\d/.test(sniff(bytes, 0, 8)) &&
        /%%EOF\s*$/.test(decoder.decode(bytes.subarray(-1024)))
    case 'image/jpeg':
      return ['jpg', 'jpeg'].includes(extension ?? '') && bytes.length >= 5 &&
        bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217
    case 'image/png':
      return extension === 'png' && bytes.length >= 45 && sniff(bytes, 0, 8) === '\x89PNG\r\n\x1a\n' &&
        sniff(bytes, 12, 4) === 'IHDR' && sniff(bytes, bytes.length - 8, 4) === 'IEND'
    case 'image/webp':
      return extension === 'webp' && bytes.length >= 20 && sniff(bytes, 0, 4) === 'RIFF' &&
        sniff(bytes, 8, 4) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(sniff(bytes, 12, 4)) &&
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true) + 8 === bytes.length
    case docx:
      return extension === 'docx' && await wordPackage(bytes)
    default:
      return false
  }
}
