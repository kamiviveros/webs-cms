import 'dotenv/config'
import { getPayload } from 'payload'
import sharp from 'sharp'

import config from '../src/payload.config.js'

async function main() {
  const payload = await getPayload({ config })

  const tenants = await payload.find({
    collection: 'tenants',
    where: { slug: { equals: 'panaderia-lopez' } },
    limit: 1,
  })
  const tenant = tenants.docs[0]
  if (!tenant) {
    throw new Error('Tenant "panaderia-lopez" not found. Create it first from the admin panel.')
  }

  const placeholder = await sharp({
    create: { width: 800, height: 500, channels: 3, background: { r: 235, g: 200, b: 150 } },
  })
    .png()
    .toBuffer()

  const media = await payload.create({
    collection: 'media',
    data: { alt: 'Imagen de ejemplo', tenant: tenant.id },
    file: {
      data: placeholder,
      mimetype: 'image/png',
      name: 'placeholder.png',
      size: placeholder.length,
    },
  })

  await payload.create({
    collection: 'pages',
    data: {
      tenant: tenant.id,
      title: 'Inicio',
      slug: 'home',
      sections: [
        {
          key: 'hero-title',
          heading: 'Pan artesanal todos los días',
          text: {
            root: {
              type: 'root',
              children: [
                {
                  type: 'paragraph',
                  children: [{ type: 'text', text: 'Hecho a mano, con ingredientes de estación.' }],
                  version: 1,
                },
              ],
              direction: 'ltr',
              format: '',
              indent: 0,
              version: 1,
            },
          },
          image: media.id,
        },
      ],
    },
  })

  await payload.create({
    collection: 'posts',
    data: {
      tenant: tenant.id,
      title: 'Nuevo horario de verano',
      slug: 'nuevo-horario-de-verano',
      excerpt: 'A partir de diciembre abrimos hasta más tarde.',
      publishedDate: new Date().toISOString(),
      coverImage: media.id,
    },
  })

  await payload.create({
    collection: 'products',
    data: {
      tenant: tenant.id,
      name: 'Medialunas (docena)',
      slug: 'medialunas-docena',
      price: 4500,
      currency: 'ARS',
      stock: 20,
      status: 'published',
      images: [{ image: media.id }],
    },
  })

  await payload.create({
    collection: 'testimonials',
    data: {
      tenant: tenant.id,
      authorName: 'María Fernández',
      authorRole: 'Clienta habitué',
      quote: 'El mejor pan de la zona, siempre fresco.',
      rating: 5,
      featured: true,
    },
  })

  await payload.create({
    collection: 'gallery-items',
    data: {
      tenant: tenant.id,
      title: 'Vidriera',
      category: 'local',
      order: 1,
      image: media.id,
    },
  })

  console.log('Seed OK. Tenant ID:', tenant.id, 'Tenant slug:', tenant.slug)
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
