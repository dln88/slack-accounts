export const ACCOUNT_COLORS = [
  '#E5484D', // red
  '#F76B15', // orange
  '#FFB224', // amber
  '#30A46C', // green
  '#12A594', // teal
  '#0090FF', // blue
  '#8E4EC6', // violet
  '#D6409F' // pink
]

export function isHexColor(s: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(s)
}

/** Black or white, whichever reads better on the given background. */
export function readableTextColor(hex: string): '#000000' | '#ffffff' {
  if (!isHexColor(hex)) return '#ffffff'
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const lum = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  return lum > 0.4 ? '#000000' : '#ffffff'
}

/** First palette color not already used by the given accounts. */
export function nextColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()))
  return ACCOUNT_COLORS.find((c) => !taken.has(c.toLowerCase())) ?? ACCOUNT_COLORS[used.length % ACCOUNT_COLORS.length]
}

export function initials(name: string): string {
  const parts = name
    .replace(/[()[\]]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase()
  return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase()
}
