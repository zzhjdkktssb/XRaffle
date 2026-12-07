export function Identicon({ address }: { address: string }) {
  const hex = address.toLowerCase().replace(/^0x/, "").padEnd(40, "0")
  const rects: Array<{ x: number; y: number; opacity: number }> = []
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const nibble = Number.parseInt(hex[row * 3 + col] || "0", 16)
      if (nibble < 8) continue
      const opacity = 0.55 + (nibble % 5) * 0.1
      for (const mirror of new Set([col, 4 - col])) {
        rects.push({ x: mirror * 6, y: row * 6, opacity })
      }
    }
  }
  if (rects.length === 0) rects.push({ x: 12, y: 12, opacity: 0.9 })
  return (
    <svg className="idn" viewBox="0 0 30 30" aria-hidden="true">
      {rects.map((rect, index) => (
        <rect key={index} x={rect.x} y={rect.y} width="6" height="6" rx="1.2" opacity={rect.opacity} />
      ))}
    </svg>
  )
}
