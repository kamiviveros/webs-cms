import type { CollectionConfig } from 'payload'

import { enforceModuleEnabled, readAccessForModule } from '../access/moduleGate'

export const GalleryItems: CollectionConfig = {
  slug: 'gallery-items',
  labels: { singular: 'Imagen de galería', plural: 'Galería' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'category', 'order'],
  },
  access: {
    // Only visible/readable for tenants that have the "gallery" module enabled.
    read: readAccessForModule('gallery'),
  },
  hooks: {
    beforeChange: [enforceModuleEnabled('gallery')],
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Título (opcional)',
    },
    {
      name: 'image',
      type: 'upload',
      relationTo: 'media',
      required: true,
    },
    {
      name: 'category',
      type: 'text',
      admin: {
        description: 'Para agrupar fotos, ej: "eventos", "productos" (opcional)',
      },
    },
    {
      name: 'order',
      type: 'number',
      label: 'Orden',
      admin: {
        description: 'Número para ordenar las fotos (menor = primero)',
      },
    },
  ],
}
