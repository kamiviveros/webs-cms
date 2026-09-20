import type { CollectionConfig } from 'payload'

import { enforceModuleEnabled, readAccessForModule } from '../access/moduleGate'

export const Products: CollectionConfig = {
  slug: 'products',
  labels: { singular: 'Producto', plural: 'Tienda' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'price', 'stock', 'status'],
  },
  access: {
    // Only visible/readable for tenants that have the "shop" module enabled.
    read: readAccessForModule('shop'),
  },
  hooks: {
    beforeChange: [enforceModuleEnabled('shop')],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
    },
    {
      name: 'description',
      type: 'richText',
    },
    {
      name: 'price',
      type: 'number',
      required: true,
      min: 0,
    },
    {
      name: 'currency',
      type: 'select',
      defaultValue: 'ARS',
      options: [
        { label: 'ARS', value: 'ARS' },
        { label: 'USD', value: 'USD' },
      ],
    },
    {
      name: 'sku',
      type: 'text',
    },
    {
      name: 'stock',
      type: 'number',
      min: 0,
    },
    {
      name: 'images',
      type: 'array',
      labels: { singular: 'Imagen', plural: 'Imágenes' },
      fields: [
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
          required: true,
        },
      ],
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'draft',
      options: [
        { label: 'Borrador', value: 'draft' },
        { label: 'Publicado', value: 'published' },
      ],
    },
  ],
}
