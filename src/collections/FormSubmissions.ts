import type { CollectionConfig } from 'payload'

import { enforceModuleEnabled, readAccessForModule } from '../access/moduleGate'

const MAX_TEXT_LENGTH = 200
const MAX_MESSAGE_LENGTH = 5000

export const FormSubmissions: CollectionConfig = {
  slug: 'form-submissions',
  labels: { singular: 'Mensaje recibido', plural: 'Formularios' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'email', 'status', 'createdAt'],
  },
  access: {
    // Only visible/readable for tenants that have the "forms" module enabled.
    // Public submissions don't go through this collection's default create access
    // (blocked by the multi-tenant plugin, which expects a logged-in tenant member) —
    // they go through the public /submit endpoint below, which uses the Local API.
    read: readAccessForModule('forms'),
  },
  hooks: {
    beforeChange: [enforceModuleEnabled('forms')],
  },
  endpoints: [
    {
      path: '/submit',
      method: 'post',
      handler: async (req) => {
        let body: Record<string, unknown> = {}
        try {
          body = (await req.json?.()) ?? {}
        } catch {
          return Response.json({ error: 'Cuerpo de la solicitud inválido.' }, { status: 400 })
        }

        const { tenantSlug, name, email, phone, message, sourcePage } = body as Record<
          string,
          string | undefined
        >

        if (!tenantSlug || !name || !email || !message) {
          return Response.json(
            { error: 'Faltan campos requeridos: tenantSlug, name, email, message.' },
            { status: 400 },
          )
        }

        const tenants = await req.payload.find({
          collection: 'tenants',
          where: { slug: { equals: tenantSlug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })

        const tenant = tenants.docs[0]
        if (!tenant || tenant.status !== 'active') {
          return Response.json({ error: 'Cliente no encontrado.' }, { status: 404 })
        }

        try {
          await req.payload.create({
            collection: 'form-submissions',
            data: {
              tenant: tenant.id,
              name: String(name).slice(0, MAX_TEXT_LENGTH),
              email: String(email).slice(0, MAX_TEXT_LENGTH),
              phone: phone ? String(phone).slice(0, MAX_TEXT_LENGTH) : undefined,
              message: String(message).slice(0, MAX_MESSAGE_LENGTH),
              sourcePage: sourcePage ? String(sourcePage).slice(0, MAX_TEXT_LENGTH) : undefined,
            },
            overrideAccess: true,
          })
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : 'No se pudo enviar el formulario.'
          return Response.json({ error: errorMessage }, { status: 403 })
        }

        return Response.json({ success: true }, { status: 201 })
      },
    },
  ],
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'email',
      type: 'text',
      required: true,
    },
    {
      name: 'phone',
      type: 'text',
    },
    {
      name: 'message',
      type: 'textarea',
      required: true,
    },
    {
      name: 'sourcePage',
      type: 'text',
      label: 'Página de origen',
      admin: {
        description: 'De qué página del sitio vino el mensaje (opcional)',
      },
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'new',
      options: [
        { label: 'Nuevo', value: 'new' },
        { label: 'Leído', value: 'read' },
        { label: 'Archivado', value: 'archived' },
      ],
    },
  ],
}
