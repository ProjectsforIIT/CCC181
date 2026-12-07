import { IdentityError } from './handler.ts'

const gmailHost = 'smtp.gmail.com'
const mailbox = /^[^\s@<>,;:"()[\]\\\p{Cc}]+@[^\s@<>,;:"()[\]\\\p{Cc}]+\.[^\s@<>,;:"()[\]\\\p{Cc}]+$/u

export type GmailTransportOptions = {
  host: string
  port: number
  secure: boolean
  auth: { user: string; pass: string }
  tls: { servername: string; rejectUnauthorized: boolean; minVersion: 'TLSv1.2' }
  logger: false
  debug: false
  disableFileAccess: true
  disableUrlAccess: true
  connectionTimeout: number
  greetingTimeout: number
  socketTimeout: number
}

type InvitationMessage = {
  from: { address: string; name: string }
  to: { address: string; name: string }
  subject: string
  text: string
}

export type CreateGmailTransport = (options: GmailTransportOptions) => {
  sendMail(message: InvitationMessage): Promise<{ accepted: unknown[]; rejected: unknown[] }>
}

export async function deliverGmailInvitation(
  createTransport: CreateGmailTransport, user: string, password: string, email: string, link: string,
) {
  try {
    if (!mailbox.test(user) || !mailbox.test(email) || !password) throw new Error()
    const transport = createTransport({
      host: gmailHost,
      port: 465,
      secure: true,
      auth: { user, pass: password },
      tls: { servername: gmailHost, rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      logger: false,
      debug: false,
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    })
    const receipt = await transport.sendMail({
      from: { address: user, name: '' },
      to: { address: email, name: '' },
      subject: 'Your workspace invitation',
      text: `You have been invited to the workspace. Open the link below to accept the invitation.\n\n${link}\n`,
    })
    if (receipt.accepted.length !== 1 || receipt.rejected.length !== 0) throw new Error()
  } catch {
    throw new IdentityError(503, 'invite_delivery_unavailable')
  }
}
