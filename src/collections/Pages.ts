import type { CollectionConfig } from 'payload'

export const Pages: CollectionConfig = {
  slug: 'pages',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'updatedAt'],
  },
  access: {
    // Content is public so client static sites (Netlify, etc.) can fetch it without auth.
    read: () => true,
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      admin: {
        description: 'Usado para que tu HTML sepa qué página pedir (ej: "home", "sobre-nosotros")',
      },
    },
    {
      name: 'sections',
      type: 'array',
      labels: { singular: 'Sección', plural: 'Secciones' },
      fields: [
        {
          name: 'key',
          type: 'text',
          required: true,
          admin: {
            description: 'Identificador que usás en el HTML (ej: "hero-title", "cta-texto")',
          },
        },
        {
          name: 'heading',
          type: 'text',
        },
        {
          name: 'text',
          type: 'richText',
        },
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
        },
      ],
    },
  ],
}
