import './globals.css'
import { connection } from 'next/server'

export const metadata = {
  title: { default: 'Folio', template: '%s · Folio' },
  description: 'A shared workspace for collaborative documents.',
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  // Inline framework scripts need the current request's CSP nonce.
  await connection()
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
