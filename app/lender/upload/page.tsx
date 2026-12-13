import Link from 'next/link'
import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatIst } from '@/lib/format'
import { createClient } from '@/lib/supabase/server'
import { Uploader } from './uploader'

export const metadata = { title: 'Upload loans - Duezy' }

type Import = { id: string; filename: string; rows_ok: number; rows_failed: number; created_at: string }

export default async function UploadPage() {
  await requireRole('lender')
  const supabase = await createClient()
  const { data: imports, error } = await supabase
    .from('csv_imports')
    .select('id, filename, rows_ok, rows_failed, created_at')
    .order('created_at', { ascending: false })
    .limit(10)
    .returns<Import[]>()
  if (error) throw new Error('Could not load past uploads')

  return (
    <>
      <TopBar />
      <main className="page">
        <p><Link href="/lender">Back to dashboard</Link></p>
        <h1>Upload loans</h1>
        <Uploader />

        <h2>Past uploads</h2>
        {imports.length === 0 ? (
          <p className="muted">No uploads yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>File</th><th>Uploaded</th><th className="num">Imported</th><th className="num">Skipped</th></tr></thead>
              <tbody>
                {imports.map((item) => (
                  <tr key={item.id}>
                    <td>{item.filename}</td>
                    <td>{formatIst(item.created_at)}</td>
                    <td className="num">{item.rows_ok}</td>
                    <td className="num">{item.rows_failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  )
}
