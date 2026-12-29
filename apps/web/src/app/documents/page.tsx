import { Uuid } from '@sync/schemas'
import ShareDialog from '../../components/ShareDialog'
import Account from '../../components/Account'
import { Brand } from '../../components/Brand'
import Documents from '../../components/Documents'
export const metadata = { title: 'Documents' }
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ share?: string | string[] }>
}) {
  const share = Uuid.safeParse((await searchParams).share)
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-5">
        <Brand />
        <Account />
      </header>
      <h1 className="mt-20 mb-8">Documents</h1>
      {share.success ? <ShareDialog documentId={share.data} /> : <Documents />}
    </main>
  )
}
