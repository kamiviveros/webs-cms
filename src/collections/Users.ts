import type { CollectionConfig } from 'payload'

export const Users: CollectionConfig = {
  slug: 'users',
  admin: {
    useAsTitle: 'email',
    defaultColumns: ['email', 'role'],
  },
  auth: true,
  fields: [
    // Email added by default
    {
      name: 'role',
      type: 'select',
      defaultValue: 'client',
      options: [
        { label: 'Super Admin (vos, la agencia)', value: 'super-admin' },
        { label: 'Cliente', value: 'client' },
      ],
      access: {
        // Only super-admins can change roles (a client can't promote themselves).
        update: ({ req }) => req.user?.role === 'super-admin',
      },
    },
  ],
}
