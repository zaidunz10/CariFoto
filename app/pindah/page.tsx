'use client'

import { useEffect } from 'react'
import { SITE_URL } from '@/lib/site'
import {
  buildRiderHandoffTargetUrl,
  readRiderHandoffFromStorage,
} from '@/lib/chat'

// Old-domain landing page (see redirects in next.config.ts). It is static, so the
// old host serves it from the CDN; it carries the rider's chat identity over.
export default function PindahPage() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const path = params.get('path')
    params.delete('path')
    window.location.replace(
      buildRiderHandoffTargetUrl(
        SITE_URL,
        path,
        params,
        readRiderHandoffFromStorage(),
      ),
    )
  }, [])

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#100E17] px-4 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center shadow-2xl">
        <p className="text-sm font-bold">CariFoto pindah alamat</p>
        <p className="mt-2 text-xs text-[#AAA1B8]">
          Sedang mengalihkan ke alamat baru…
        </p>
        <a
          href={SITE_URL}
          className="mt-4 inline-block text-xs font-bold text-[#B79CFF] hover:underline"
        >
          Klik di sini kalau tidak otomatis
        </a>
      </div>
    </main>
  )
}
