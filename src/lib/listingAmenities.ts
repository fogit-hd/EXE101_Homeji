import { amenityLabel } from './labels'

const key = (label: string) => label.trim().toLocaleLowerCase('vi-VN')
const priorities = new Set(['Máy lạnh', 'Máy nước nóng', 'Bếp', 'Giờ tự do', 'Không chung chủ'].map(key))

/** Normalize and rank only supplied amenities; never infer them from a title. */
export function rankedListingAmenities(values: readonly string[], selected: readonly string[] = []) {
  const wanted = new Set(selected.map(value => key(amenityLabel(value))))
  const unique = new Map<string, string>()
  for (const raw of values) {
    if (!raw.trim()) continue
    const label = amenityLabel(raw)
    if (!unique.has(key(label))) unique.set(key(label), label)
  }
  return [...unique.values()].map(label => ({ label, matched: wanted.has(key(label)), primary: priorities.has(key(label)) }))
    .sort((a, b) => Number(b.matched) - Number(a.matched) || Number(b.primary) - Number(a.primary))
}
