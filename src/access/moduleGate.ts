import type { Access, CollectionBeforeChangeHook } from 'payload'
import { APIError } from 'payload'

import type { ModuleSlug } from '../lib/modules'

import { isSuperAdmin } from './isSuperAdmin'

/**
 * Restricts read access (admin UI + public API) to only documents whose tenant
 * has the given module enabled. Super-admins always see everything.
 */
export const readAccessForModule = (moduleSlug: ModuleSlug): Access => {
  return async ({ req }) => {
    if (isSuperAdmin(req.user)) return true

    const enabledTenants = await req.payload.find({
      collection: 'tenants',
      where: {
        and: [{ modules: { contains: moduleSlug } }, { status: { equals: 'active' } }],
      },
      limit: 0,
      depth: 0,
      overrideAccess: true,
    })

    const tenantIds = enabledTenants.docs.map((tenant) => tenant.id)
    if (tenantIds.length === 0) return false

    return { tenant: { in: tenantIds } }
  }
}

/**
 * Blocks create/update if the document's tenant does not have the module enabled.
 * This is the actual enforcement: even if a client user has a tenant assigned,
 * they cannot save content for a module you haven't sold/enabled for them.
 */
export const enforceModuleEnabled = (moduleSlug: ModuleSlug): CollectionBeforeChangeHook => {
  return async ({ data, req, originalDoc }) => {
    if (isSuperAdmin(req.user)) return data

    const tenantRef = data?.tenant ?? originalDoc?.tenant
    const tenantId = typeof tenantRef === 'object' && tenantRef !== null ? tenantRef.id : tenantRef

    if (!tenantId) {
      throw new APIError('Este contenido necesita tener un cliente (tenant) asignado.', 400)
    }

    const tenant = await req.payload.findByID({
      collection: 'tenants',
      id: tenantId,
      depth: 0,
      overrideAccess: true,
    })

    if (!tenant?.modules?.includes(moduleSlug)) {
      throw new APIError(
        `El módulo "${moduleSlug}" no está habilitado para este cliente. Activalo desde Tenants para poder guardar este contenido.`,
        403,
      )
    }

    return data
  }
}
