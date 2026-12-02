import { useEffect, type ReactNode } from 'react'

export function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  // ipcRenderer.invoke wraps errors as "Error invoking remote method 'x': Error: <message>"
  return msg.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}
