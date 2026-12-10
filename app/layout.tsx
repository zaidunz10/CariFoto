import type { Metadata, Viewport } from 'next'
import './globals.css'
import { SITE_URL } from '@/lib/site'
import RiderHandoffReceiver from '@/components/RiderHandoffReceiver'

const SITE_TITLE =
  'CariFotoku | Cari Foto Motoran Sunmori & Satmori Ciwidey, Lembang, Cijapati'
const SITE_DESCRIPTION =
  'CariFotoku (carifotoku.com): cari foto motoran kamu dari sesi sunmori & satmori di Ciwidey, Lembang, Cijapati, Ciater Subang, Kuningan, dan lainnya. Cari lewat plat nomor, model motor, atau warna jaket, lalu unduh foto HD atau chat fotografernya.'

// Tells Google the site's name and logo (used for the site name and favicon in results).
const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'CariFotoku',
      alternateName: ['CariFoto', 'Cari Fotoku', 'carifotoku.com'],
      url: `${SITE_URL}/`,
      inLanguage: 'id-ID',
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'CariFotoku',
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/icon.png`,
    },
  ],
}

// One viewport tag (a manual <meta> in <head> was added next to Next.js's default one).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#100E17',
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: 'CariFotoku',
  title: {
    default: SITE_TITLE,
    template: '%s | CariFotoku',
  },
  description: SITE_DESCRIPTION,
  keywords: [
    'carifotoku',
    'cari fotoku',
    'carifoto',
    'carifoto ciwidey',
    'cari foto motor',
    'cari foto motoran',
    'foto motoran',
    'foto sunmori',
    'foto satmori',
    'sunmori lembang',
    'satmori lembang',
    'foto lembang',
    'sunmori cijapati',
    'satmori cijapati',
    'foto cijapati',
    'satmori ciwidey',
    'cari foto ciwidey',
    'foto ciwidey',
    'sunmori ciwidey',
    'hunting foto ciwidey',
    'session foto ciwidey',
    'jasa foto ciwidey',
    'fotografer ciwidey',
    'sunmori foto ciwidey',
    'tempat foto ciwidey',
    'wisata foto ciwidey',
    'cari foto',
    'hunting foto',
    'session photo',
    'foto wisata',
    'foto event',
  ],
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    siteName: 'CariFotoku',
    locale: 'id_ID',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body className="bg-[#100E17] text-white antialiased min-h-screen selection:bg-[#7B4FE0] selection:text-white" suppressHydrationWarning>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(STRUCTURED_DATA).replace(/</g, '\\u003c'),
          }}
        />
        <RiderHandoffReceiver />
        {children}
      </body>
    </html>
  )
}
