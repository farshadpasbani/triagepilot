// Cheap heuristics run before any model call. "Obvious" noise deserves an
// obvious filter; anything borderline goes through to Claude.
export function isNoise(t: { title: string; description: string }): boolean {
  const combined = `${t.title} ${t.description}`.trim()
  if (combined.length < 25) return true
  if (/^\s*test(ing)?\b/i.test(t.title) && combined.length < 60) return true
  const words = combined.toLowerCase().split(/\s+/)
  const unique = new Set(words)
  if (words.length >= 3 && unique.size / words.length < 0.5) return true // repeated-token mash
  if (/^[asdfjkl;qwerzxcv\s]+$/i.test(combined)) return true // keyboard mash rows
  return false
}
