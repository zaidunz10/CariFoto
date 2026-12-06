import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Pindah alamat',
  robots: { index: false, follow: false },
}

export default function PindahLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
