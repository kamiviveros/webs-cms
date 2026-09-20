import { postgresAdapter } from '@payloadcms/db-postgres'
import { multiTenantPlugin } from '@payloadcms/plugin-multi-tenant'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { Users } from './collections/Users'
import { Media } from './collections/Media'
import { Tenants } from './collections/Tenants'
import { Pages } from './collections/Pages'
import { Posts } from './collections/Posts'
import { Products } from './collections/Products'
import { Testimonials } from './collections/Testimonials'
import { GalleryItems } from './collections/GalleryItems'
import { FormSubmissions } from './collections/FormSubmissions'
import type { Config } from './payload-types'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  collections: [
    Users,
    Media,
    Tenants,
    Pages,
    Posts,
    Products,
    Testimonials,
    GalleryItems,
    FormSubmissions,
  ],
  editor: lexicalEditor(),
  // Public: client static sites (on their own domains) fetch/post content from here.
  cors: '*',
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URI || '',
      // Supabase (and most hosted Postgres) require SSL; a local "localhost" db doesn't.
      ssl: (process.env.DATABASE_URI || '').includes('localhost')
        ? undefined
        : { rejectUnauthorized: false },
    },
  }),
  sharp,
  plugins: [
    multiTenantPlugin<Config>({
      collections: {
        pages: {},
        posts: {},
        media: {},
        products: {},
        testimonials: {},
        'gallery-items': {},
        'form-submissions': {},
      },
      tenantsSlug: Tenants.slug,
      userHasAccessToAllTenants: (user) => user?.role === 'super-admin',
    }),
  ],
})
