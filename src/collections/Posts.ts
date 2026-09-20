import type { CollectionConfig } from 'payload'

import { enforceModuleEnabled, readAccessForModule } from '../access/moduleGate'

export const Posts: CollectionConfig = {
  slug: 'posts',
  labels: { singular: 'Post de blog', plural: 'Blog' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'publishedDate', 'updatedAt'],
  },
  access: {
    // Only visible/readable for tenants that have the "blog" module enabled.
    read: readAccessForModule('blog'),
  },
  hooks: {
    beforeChange: [enforceModuleEnabled('blog')],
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
    },
    {
      name: 'excerpt',
      type: 'textarea',
    },
    {
      name: 'content',
      type: 'richText',
    },
    {
      name: 'coverImage',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'publishedDate',
      type: 'date',
    },
  ],
}
