import type { Metadata } from 'next'
import React from 'react'

import '@/workspace/workspace.css'

export const metadata: Metadata = {
  title: 'Espacio de trabajo',
  description: 'Notas, documentos y bases de datos en un solo lugar.',
}

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className="ws-body">{children}</body>
    </html>
  )
}
