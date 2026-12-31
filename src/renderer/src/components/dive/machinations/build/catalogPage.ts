import { computed, ref, watch, type Ref, type WatchSource } from 'vue'

/** Keep a bounded DOM even when a catalog has thousands of rows. Filtering and
 * selection operate on the full list, never on the visible subset. */
export function catalogPage<T>(
  source: Readonly<Ref<readonly T[]>>,
  size: number,
  filters: WatchSource[] = []
) {
  const page = ref(1)
  const pages = computed(() => Math.max(1, Math.ceil(source.value.length / size)))
  const start = computed(() => (page.value - 1) * size)
  const rows = computed(() => source.value.slice(start.value, start.value + size))
  watch(pages, (count) => {
    page.value = Math.min(page.value, count)
  })
  if (filters.length)
    watch(filters, () => {
      page.value = 1
    })
  function reveal(index: number) {
    page.value = Math.min(pages.value, Math.max(1, Math.floor(index / size) + 1))
  }
  return { page, pages, start, rows, reveal }
}
