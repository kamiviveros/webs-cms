import type { CollectionConfig } from 'payload'

import { isSuperAdmin } from '../access/isSuperAdmin'
import { AVAILABLE_MODULES } from '../lib/modules'

export const Tenants: CollectionConfig = {
  slug: 'tenants',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'status', 'modules'],
  },
  access: {
    // Only you (super-admin) can create/delete tenants and change their modules.
    create: ({ req }) => isSuperAdmin(req.user),
    delete: ({ req }) => isSuperAdmin(req.user),
    update: ({ req }) => isSuperAdmin(req.user),
    // Clients can only see their own tenant(s), never the full client list.
    read: ({ req }) => {
      if (isSuperAdmin(req.user)) return true
      if (!req.user) return false

      const tenantIds = (req.user.tenants ?? [])
        .map((row) => (typeof row.tenant === 'object' ? row.tenant?.id : row.tenant))
        .filter(Boolean)

      if (tenantIds.length === 0) return false

      return { id: { in: tenantIds } }
    },
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Nombre del cliente / proyecto',
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      admin: {
        description: 'Identificador único, usado en la API (ej: "panaderia-lopez")',
      },
    },
    {
      name: 'domain',
      type: 'text',
      admin: {
        description: 'Dominio del sitio del cliente (ej: panaderialopez.com), opcional',
      },
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'active',
      options: [
        { label: 'Activo', value: 'active' },
        { label: 'Suspendido', value: 'suspended' },
      ],
    },
    {
      name: 'modules',
      type: 'select',
      hasMany: true,
      options: [...AVAILABLE_MODULES],
      admin: {
        description:
          'Módulos habilitados para este cliente. Si un módulo no está seleccionado, el cliente no puede ver ni editar ese contenido.',
      },
    },
  ],
}
