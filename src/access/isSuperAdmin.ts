import type { User } from '../payload-types'

export const isSuperAdmin = (user: User | null): boolean => {
  return user?.role === 'super-admin'
}
