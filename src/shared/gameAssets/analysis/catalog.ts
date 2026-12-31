import data from './catalogData.json'
import aliases from '../adapters/titles.json'
import { genres, type Genre, type Lang, type Recognition } from './contract'

export function genreLabel(genre: Genre, lang: Lang): string {
  return data[genre][lang][0]!
}

// Normalize punctuation and width without treating a short Latin alias inside a word as a hit.
function normalize(value: string) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, '')
}
function words(text: string) {
  return text.split('|').map((raw) => {
    const value = normalize(raw)
    const pattern = value.split(' ').join(' *')
    const start = /^[a-z0-9]/.test(value) ? '(?<![a-z0-9])' : ''
    const end = /[a-z0-9]$/.test(value) ? '(?![a-z])' : ''
    return { raw, value, re: new RegExp(start + pattern + end, 'u') }
  })
}
function valid(items: string[]) {
  return Array.from(new Set(items.filter((g): g is Genre => genres.includes(g as Genre))))
}
const titles = Object.entries(aliases).flatMap(([ids, list]) =>
  words(list).map((word) => ({ ...word, ids: valid(ids.split(' ')) }))
)
const terms = genres.flatMap((id) => words(data[id].keywords).map((word) => ({ ...word, id })))

export function recognizeGame(
  title: string,
  lang: Lang,
  description = '',
  override?: Genre[]
): Recognition {
  const t = data.recognition[lang]
  const name = title.trim().slice(0, 128)
  const normalized = normalize(name)
  const manual = valid(override ?? [])
  const result = (ids: Genre[], source: Recognition['source'], reason: string): Recognition => {
    const selected = ids.length > 1 ? ids.filter((id) => id !== 'general') : ids
    const mechanics = selected.flatMap((id) => data[id][lang].slice(1))
    return {
      title: name || t.empty,
      genres: selected,
      source,
      mechanics: [...new Set(mechanics)],
      reason
    }
  }
  if (manual.length) return result(manual, 'manual', t.manual)

  // Prefer a compound title over its base game. Descriptions may introduce secondary mechanics.
  const known =
    titles.find((x) => x.value === normalized) ??
    titles.filter((x) => x.re.test(normalized)).sort((a, b) => b.value.length - a.value.length)[0]
  const clues =
    (!known ? normalized : normalized.replace(known.re, ' ')) +
    ' ' +
    normalize(description.slice(0, 1200))
  const hits = terms
    .flatMap((x) => {
      const index = clues.search(x.re)
      return index < 0 ? [] : [{ ...x, index }]
    })
    .sort((a, b) => a.index - b.index || b.value.length - a.value.length)
  const ids = valid([...(known?.ids ?? []), ...hits.map((x) => x.id)])
  if (known) return result(ids, 'catalog', t.catalog + ' · ' + known.raw)
  if (ids.length)
    return result(
      ids,
      'keywords',
      t.keywords +
        ' · ' +
        hits
          .slice(0, 4)
          .map((x) => x.raw)
          .join(' / ')
    )
  return result(['general'], 'unknown', t.unknown)
}
