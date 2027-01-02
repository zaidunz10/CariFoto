import type { Metadata, Viewport } from 'next'
import { Plus_Jakarta_Sans, Source_Serif_4 } from 'next/font/google'
import { ADSENSE_CLIENT } from '@/lib/adsense'
import './globals.css'
import { CONTACT_EMAIL, CONTACT_PHONE, SITE_URL, SOCIAL_PROFILES } from '@/lib/site'
import RiderHandoffReceiver from '@/components/RiderHandoffReceiver'
import Analytics from '@/components/Analytics'
import SiteFooter from '@/components/SiteFooter'
import AgentTools from '@/components/AgentTools'

// Plus Jakarta Sans untuk semua teks; Source Serif 4 miring hanya untuk satu kata aksen di judul.
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  display: 'swap',
})
const serif = Source_Serif_4({
  subsets: ['latin'],
  style: 'italic',
  weight: '600',
  variable: '--font-serif4',
  display: 'swap',
})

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
      description:
        'Tempat rider mencari foto motoran dari sesi sunmori dan satmori yang diunggah fotografer jalanan.',
      sameAs: SOCIAL_PROFILES,
      email: CONTACT_EMAIL,
      telephone: CONTACT_PHONE,
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Bandung',
        addressRegion: 'Jawa Barat',
        addressCountry: 'ID',
      },
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: CONTACT_EMAIL,
        telephone: CONTACT_PHONE,
        availableLanguage: ['id'],
      },
    },
    {
      '@type': 'Service',
      '@id': `${SITE_URL}/#service`,
      name: 'Cari foto motoran sunmori & satmori',
      serviceType: 'Pencarian foto motor dari sesi hunting fotografer',
      description:
        'Cari foto motor kamu lewat plat nomor, model motor, warna motor, warna jaket, atau scan foto motor dengan AI, lalu unduh foto HD atau chat fotografernya.',
      provider: { '@id': `${SITE_URL}/#organization` },
      url: `${SITE_URL}/`,
      areaServed: [
        'Ciwidey',
        'Lembang',
        'Cijapati',
        'Soroja',
        'Ciater Subang',
        'Kuningan',
        'Jawa Barat',
      ].map((name) => ({ '@type': 'Place', name })),
      availableChannel: {
        '@type': 'ServiceChannel',
        serviceUrl: `${SITE_URL}/`,
      },
    },
  ],
}

// One viewport tag (a manual <meta> in <head> was added next to Next.js's default one).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#081E36',
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Lets Google AdSense verify the site; absent until NEXT_PUBLIC_ADSENSE_CLIENT is set.
  ...(ADSENSE_CLIENT ? { other: { 'google-adsense-account': ADSENSE_CLIENT } } : {}),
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
    <html lang="id" className={`${jakarta.variable} ${serif.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-paper font-sans text-ink antialiased selection:bg-accent selection:text-ink" suppressHydrationWarning>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(STRUCTURED_DATA).replace(/</g, '\\u003c'),
          }}
        />
        <RiderHandoffReceiver />
        {children}
        <SiteFooter />
        <Analytics />
        <AgentTools />
      </body>
    </html>
  )
}
