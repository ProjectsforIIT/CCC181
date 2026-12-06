import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/button'
import { attachmentRequest, type WorkSupabaseClient } from '../../lib/supabase'
import { field, panel, WorkList, WorkStatus } from '../work/components'
import { deadlineLabel, isWorkId, pageSize, read, useCursor, useWorkRead } from '../work/data'

const metadata = 'id,email_id,uploaded_by,display_name,media_type,byte_size,created_at,finalized_at'
const maxBytes = 10_000_000
const mediaTypes: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
type SelectedFile = { file: File; name: string; mediaType: string }
type PendingUpload = SelectedFile & { previousId: string | null }

function selectedFile(file: File): SelectedFile {
  const name = file.name.trim()
  if (!name || name.length > 200 || /[/\\\p{Cc}]/u.test(name)) throw new Error('Choose a file with a valid name of up to 200 characters.')
  if (!file.size || file.size > maxBytes) throw new Error('Choose a non-empty file of up to 10 MB.')
  const extension = name.match(/\.([^.]+)$/)?.[1].toLowerCase()
  const mediaType = extension && Object.hasOwn(mediaTypes, extension) ? mediaTypes[extension] : undefined
  if (!mediaType || (file.type && file.type !== mediaType)) throw new Error('Choose a PDF, JPG, PNG, WebP, or DOCX file with a matching type.')
  return { file, name, mediaType }
}

class AttachmentResponseError extends Error {
  constructor(readonly status: number) { super('Attachment request failed') }
}

function uploadBytes(token: string, emailId: string, selection: SelectedFile, signal: AbortSignal, progress: (value: number) => void) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const { url, headers } = attachmentRequest(token, 'email_id', emailId)
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    xhr.open('POST', url)
    xhr.responseType = 'json'
    xhr.setRequestHeader('Authorization', headers.Authorization)
    xhr.setRequestHeader('apikey', headers.apikey)
    xhr.setRequestHeader('Content-Type', selection.mediaType)
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(selection.name))
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) progress(Math.min(100, Math.round(event.loaded * 100 / event.total)))
    }
    xhr.onload = () => {
      if (xhr.status !== 201) reject(new AttachmentResponseError(xhr.status))
      else if (!isWorkId(typeof xhr.response?.id === 'string' ? xhr.response.id : undefined)) reject(new Error('Missing upload receipt'))
      else resolve()
    }
    xhr.onerror = () => reject(new Error('Upload connection interrupted'))
    xhr.onabort = () => reject(new DOMException('Upload interrupted', 'AbortError'))
    xhr.onloadend = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    xhr.send(selection.file)
  })
}

function isUnavailable(error: unknown) {
  return error instanceof AttachmentResponseError && [401, 403, 404].includes(error.status)
}

export function Attachments({ client, emailId, userId, token, canUpload, recheckAccess }: {
  client: WorkSupabaseClient; emailId: string; userId: string; token: string
  canUpload: boolean; recheckAccess: () => void
}) {
  const cursor = useCursor()
  const { after } = cursor
  const load = useCallback((signal: AbortSignal) => {
    const query = client.from('email_attachments').select(metadata).eq('email_id', emailId)
      .not('finalized_at', 'is', null).order('id').limit(pageSize)
    if (after) query.gt('id', after)
    return read(query.abortSignal(signal))
  }, [after, client, emailId])
  const { result, reload } = useWorkRead(load)
  const [file, setFile] = useState<File>()
  const [pending, setPending] = useState<PendingUpload>()
  const [progress, setProgress] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [downloading, setDownloading] = useState<string>()
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const lifecycle = useRef<AbortController>(undefined)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => controller.abort()
  }, [token])

  async function latestMatch(selection: SelectedFile, signal: AbortSignal) {
    // Search over the scoped finalized list, independently of the current page.
    const row = await read(client.from('email_attachments').select(metadata).eq('email_id', emailId)
      .eq('uploaded_by', userId).eq('display_name', selection.name).eq('media_type', selection.mediaType)
      .eq('byte_size', selection.file.size).not('finalized_at', 'is', null)
      .order('finalized_at', { ascending: false }).order('id', { ascending: false }).limit(1)
      .abortSignal(signal).maybeSingle())
    return row?.id ?? null
  }

  function clearFile() {
    setPending(undefined)
    setFile(undefined)
    if (fileInput.current) fileInput.current.value = ''
  }

  function refreshList() {
    cursor.reset()
    reload(true)
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const signal = lifecycle.current?.signal
    if (!file || busy || !canUpload || !signal || signal.aborted) return
    setBusy(true)
    setProgress(undefined)
    setNotice(undefined)
    let attempt = pending
    let sent = false
    try {
      const selection = pending ?? selectedFile(file)
      const latestId = await latestMatch(selection, signal)
      if (pending && latestId && latestId !== pending.previousId) {
        clearFile()
        refreshList()
        setNotice({ text: 'A matching finalized attachment was found. Review the list before uploading another copy.' })
        return
      }
      attempt = pending ?? { ...selection, previousId: latestId }
      sent = true
      setProgress(0)
      await uploadBytes(token, emailId, attempt, signal, setProgress)
      if (signal.aborted) return
      clearFile()
      refreshList()
      setNotice({ text: 'Attachment uploaded.' })
    } catch (error) {
      if (signal.aborted) return
      if (isUnavailable(error)) {
        clearFile()
        refreshList()
        recheckAccess()
        setNotice({ error: true, text: 'Attachment upload is unavailable for your current access.' })
      } else if (error instanceof AttachmentResponseError && [400, 413, 415].includes(error.status)) {
        setPending(undefined)
        setNotice({ error: true, text: error.status === 413 ? 'The file exceeds 10 MB.' : 'The server rejected the filename or file format.' })
      } else if (sent && attempt) {
        setPending(attempt)
        refreshList()
        try {
          const latestId = await latestMatch(attempt, signal)
          if (signal.aborted) return
          if (latestId && latestId !== attempt.previousId) {
            clearFile()
            refreshList()
            setNotice({ text: 'A matching finalized attachment was found. Review the list before uploading another copy.' })
          } else {
            setNotice({ error: true, text: 'Upload could not be confirmed. The finalized list will be checked again before retrying.' })
          }
        } catch {
          if (!signal.aborted) setNotice({ error: true, text: 'Could not check finalized files. Retry will check the list before sending any bytes.' })
        }
      } else {
        setNotice({ error: true, text: pending ? 'Could not check finalized files. No bytes were sent.'
          : error instanceof Error && error.message.startsWith('Choose ') ? error.message : 'Could not check the attachment list. Try again.' })
      }
    } finally {
      if (!signal.aborted) {
        setBusy(false)
        setProgress(undefined)
      }
    }
  }

  async function download(item: { id: string; display_name: string; byte_size: number }) {
    const signal = lifecycle.current?.signal
    if (downloading || !signal || signal.aborted) return
    setDownloading(item.id)
    setNotice(undefined)
    try {
      const { url, headers } = attachmentRequest(token, 'id', item.id)
      const response = await fetch(url, { headers, signal, cache: 'no-store', credentials: 'omit', redirect: 'error' })
      if (!response.ok) throw new AttachmentResponseError(response.status)
      const blob = await response.blob()
      if (signal.aborted) return
      if (blob.size !== item.byte_size) throw new Error('Incomplete attachment')
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = item.display_name
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch (error) {
      if (signal.aborted) return
      if (isUnavailable(error)) {
        refreshList()
        recheckAccess()
      }
      setNotice({ error: true, text: isUnavailable(error) ? 'This attachment is no longer available.' : 'Could not download the attachment. Try again.' })
    } finally {
      if (!signal.aborted) setDownloading(undefined)
    }
  }

  return <section className={panel} aria-labelledby="attachments-heading">
    <h2 id="attachments-heading" className="text-lg font-semibold">Attachments</h2>
    {result.status === 'ready' ? <WorkList rows={result.data ?? []} cursor={cursor} empty="No finalized attachments.">
      {item => <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 break-words">
          <p className="font-medium">{item.display_name}</p>
          <p className="text-sm text-muted">{item.byte_size.toLocaleString()} bytes
            {item.finalized_at && <> · <time dateTime={item.finalized_at}>{deadlineLabel(item.finalized_at)}</time></>}
          </p>
        </div>
        <Button variant="outline" disabled={Boolean(downloading)} aria-label={`Download ${item.display_name}`}
          onClick={() => void download(item)}>{downloading === item.id ? 'Downloading…' : 'Download'}</Button>
      </div>}
    </WorkList> : <WorkStatus status={result.status} reload={reload} />}
    {canUpload && <form onSubmit={upload} className="mt-4 space-y-3 border-t border-line pt-4">
      <label className="block text-sm font-semibold">Choose attachment
        <input className={field} type="file" ref={fileInput} disabled={busy}
          accept=".pdf,.jpg,.jpeg,.png,.webp,.docx" aria-describedby="attachment-formats"
          onChange={event => { setFile(event.target.files?.[0]); setPending(undefined); setNotice(undefined) }} />
      </label>
      <p id="attachment-formats" className="text-sm text-muted">PDF, JPG, PNG, WebP, or DOCX. Up to 10 MB.</p>
      {progress !== undefined && <div>
        <progress className="w-full accent-accent" value={progress} max={100} aria-label="Upload progress" />
        <p role="status" className="text-sm text-muted">{progress < 100 ? `Uploading… ${progress}%` : 'Waiting for file verification…'}</p>
      </div>}
      <Button type="submit" disabled={busy || !file || result.status === 'denied'}>
        {busy ? 'Checking attachment…' : pending ? 'Retry upload' : 'Upload attachment'}
      </Button>
    </form>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={`mt-3 text-sm ${notice.error ? 'text-red-800' : 'text-muted'}`}>{notice.text}</p>}
  </section>
}
