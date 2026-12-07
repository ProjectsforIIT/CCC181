declare module 'npm:nodemailer@10.6.4' {
  const nodemailer: { createTransport: import('./gmail-delivery.ts').CreateGmailTransport }
  export default nodemailer
}
