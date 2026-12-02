import { useState, type DragEvent } from 'react'
import { initials, readableTextColor } from '../../../shared/colors'

/** HTML5 drag-to-reorder for a vertical list of tiles. */
export function useReorder(ids: string[], onReorder: (ids: string[]) => void) {
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)

  const props = (id: string) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      setDragId(id)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', id)
    },
    onDragOver: (e: DragEvent) => {
      if (!dragId) return
      e.preventDefault()
      setOverId(id)
    },
    onDragLeave: () => setOverId((o) => (o === id ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      if (dragId && dragId !== id) {
        const next = ids.filter((x) => x !== dragId)
        next.splice(next.indexOf(id), 0, dragId)
        onReorder(next)
      }
      setDragId(null)
      setOverId(null)
    },
    onDragEnd: () => {
      setDragId(null)
      setOverId(null)
    },
    'data-drop-target': overId === id && dragId !== id ? 'true' : undefined
  })
  return props
}

export function Badge({ mentions, unread }: { mentions: number; unread: boolean }) {
  if (mentions > 0) return <span className="badge">{mentions > 99 ? '99+' : mentions}</span>
  if (unread) return <span className="badge dot" aria-label="Unread" />
  return null
}

export function Avatar({ name, color, image, shape }: { name: string; color?: string; image?: string; shape: 'square' | 'circle' }) {
  const [broken, setBroken] = useState(false)
  if (image && !broken) {
    return <img className={`avatar ${shape}`} src={image} alt="" draggable={false} onError={() => setBroken(true)} />
  }
  const bg = color ?? '#4a4d52'
  return (
    <span className={`avatar ${shape}`} style={{ background: bg, color: readableTextColor(bg) }}>
      {initials(name)}
    </span>
  )
}
