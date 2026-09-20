import type { CollectionConfig } from 'payload'

import { enforceModuleEnabled, readAccessForModule } from '../access/moduleGate'

export const Testimonials: CollectionConfig = {
  slug: 'testimonials',
  labels: { singular: 'Testimonio', plural: 'Testimonios' },
  admin: {
    useAsTitle: 'authorName',
    defaultColumns: ['authorName', 'rating', 'featured'],
  },
  access: {
    // Only visible/readable for tenants that have the "testimonials" module enabled.
    read: readAccessForModule('testimonials'),
  },
  hooks: {
    beforeChange: [enforceModuleEnabled('testimonials')],
  },
  fields: [
    {
      name: 'authorName',
      type: 'text',
      required: true,
      label: 'Nombre',
    },
    {
      name: 'authorRole',
      type: 'text',
      label: 'Cargo / Empresa (opcional)',
    },
    {
      name: 'quote',
      type: 'textarea',
      required: true,
      label: 'Testimonio',
    },
    {
      name: 'rating',
      type: 'number',
      min: 1,
      max: 5,
      label: 'Puntaje (1 a 5)',
    },
    {
      name: 'photo',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'featured',
      type: 'checkbox',
      defaultValue: false,
      label: 'Destacado',
    },
  ],
}
