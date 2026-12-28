import { Brand } from '../../components/Brand'
import Documents from '../../components/Documents'
export const metadata = { title: 'Documents' }
export default function Page() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <Brand />
      <h1 className="mt-20 mb-8">Documents</h1>
      <Documents />
    </main>
  )
}
