import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachmentHandler } from './handler.ts'
import type { AttachmentServices } from './handler.ts'
import { maxBytes, validatedType } from './validation.ts'

const app = 'https://app.example.test'
const id = '10000000-0000-4000-8000-000000000001'
const pdf = new TextEncoder().encode('%PDF-1.7\nfixture\n%%EOF\n')
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

function packageFixture(entries: Record<string, string>) {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let start = 0
  for (const [name, string] of Object.entries(entries)) {
    const path = Buffer.from(name)
    const body = Buffer.from(string)
    const entry = Buffer.alloc(30)
    entry.writeUInt32LE(0x04034b50)
    entry.writeUInt32LE(body.length, 18)
    entry.writeUInt32LE(body.length, 22)
    entry.writeUInt16LE(path.length, 26)
    local.push(entry, path, body)
    const metadata = Buffer.alloc(46)
    metadata.writeUInt32LE(0x02014b50)
    metadata.writeUInt32LE(body.length, 20)
    metadata.writeUInt32LE(body.length, 24)
    metadata.writeUInt16LE(path.length, 28)
    metadata.writeUInt32LE(start, 42)
    central.push(metadata, path)
    start += entry.length + path.length + body.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(central.length / 2, 8)
  end.writeUInt16LE(central.length / 2, 10)
  end.writeUInt32LE(Buffer.concat(central).length, 12)
  end.writeUInt32LE(start, 16)
  return Buffer.concat([...local, ...central, end])
}

test('validates byte signatures, file extensions and a Word OOXML manifest', async () => {
  assert.equal(await validatedType(pdf, 'application/pdf', 'brief.PDF'), true)
  assert.equal(await validatedType(pdf, 'image/png', 'brief.png'), false)
  assert.equal(await validatedType(pdf, 'application/pdf', '../brief.pdf'), false)
  const fixtures = {
    '[Content_Types].xml': '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<Relationships/>',
    'word/document.xml': '<w:document/>',
  }
  assert.equal(await validatedType(packageFixture(fixtures), docx, 'brief.docx'), true)
  assert.equal(await validatedType(packageFixture({ ...fixtures, 'word/vbaProject.bin': 'VBA' }), docx, 'brief.docx'), false)
  assert.equal(await validatedType(packageFixture({ 'readme.txt': 'arbitrary ZIP' }), docx, 'brief.docx'), false)
  assert.equal(await validatedType(Uint8Array.of(255, 216, 255, 0, 255, 217), 'image/jpeg', 'image.jpeg'), true)
  const png = Buffer.alloc(45)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]).copy(png)
  png.write('IHDR', 12)
  png.write('IEND', 37)
  assert.equal(await validatedType(png, 'image/png', 'asset.png'), true)
  const webp = Buffer.alloc(20)
  webp.write('RIFF')
  webp.writeUInt32LE(12, 4)
  webp.write('WEBPVP8X', 8)
  assert.equal(await validatedType(webp, 'image/webp', 'asset.webp'), true)
})

function fixture() {
  const calls: string[] = []
  const services: AttachmentServices = {
    async authenticate(token) { return token === 'user' ? { p_actor: id, p_session: id } : null },
    async reserve(_, email, name, type, size) {
      calls.push('reserve')
      assert.equal(email, id)
      assert.equal(name, 'brief.pdf')
      assert.equal(type, 'application/pdf')
      assert.equal(size, pdf.length)
      return id
    },
    async upload(object, bytes) {
      assert.equal(object, id)
      assert.deepEqual(bytes, pdf)
      calls.push('upload')
    },
    async finalize() { calls.push('finalize') },
    async download() { return { body: new Blob([pdf]), size: pdf.length } },
    async cleanup() { calls.push('cleanup'); return 1 },
  }
  return { calls, handler: attachmentHandler(services, app, 'operator-only') }
}

test('bounds streams and validates content before reservation, then uses the generated object ID', async () => {
  const { calls, handler } = fixture()
  const headers = { Authorization: 'Bearer user', 'Content-Type': 'application/pdf', 'X-File-Name': 'brief.pdf' }
  const url = app + '?email_id=' + id
  const invalid = await handler(new Request(url, { method: 'POST', headers, body: 'not a PDF' }))
  assert.equal(invalid.status, 415)
  const large = await handler(new Request(url, { method: 'POST', headers, body: new Uint8Array(maxBytes + 1) }))
  assert.equal(large.status, 413)
  assert.deepEqual(calls, [])
  const uploaded = await handler(new Request(url, { method: 'POST', headers, body: pdf }))
  assert.equal(uploaded.status, 201)
  assert.deepEqual(await uploaded.json(), { id })
  assert.deepEqual(calls, ['reserve', 'upload', 'finalize'])
})

test('requires authentication, returns an uncached download, and isolates operator cleanup', async () => {
  const { calls, handler } = fixture()
  const url = app + '?id=' + id
  assert.equal((await handler(new Request(url))).status, 401)
  const download = await handler(new Request(url, { headers: { Authorization: 'Bearer user' } }))
  assert.equal(download.headers.get('Content-Disposition'), 'attachment')
  assert.equal(download.headers.get('Cache-Control'), 'no-store')
  assert.equal(download.headers.get('Content-Type'), 'application/octet-stream')
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), pdf)
  const cleanup = (token: string, origin?: string) => handler(new Request(app + '?action=cleanup', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, ...(origin ? { Origin: origin } : {}) },
  }))
  assert.equal((await cleanup('user')).status, 403)
  assert.equal((await cleanup('operator-only', app)).status, 403)
  assert.equal((await cleanup('operator-only')).status, 200)
  assert.deepEqual(calls, ['cleanup'])
})
