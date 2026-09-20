export const AVAILABLE_MODULES = [
  { label: 'Blog', value: 'blog' },
  { label: 'Tienda / Productos', value: 'shop' },
  { label: 'Testimonios', value: 'testimonials' },
  { label: 'Galería', value: 'gallery' },
  { label: 'Formularios de contacto', value: 'forms' },
] as const

export type ModuleSlug = (typeof AVAILABLE_MODULES)[number]['value']
