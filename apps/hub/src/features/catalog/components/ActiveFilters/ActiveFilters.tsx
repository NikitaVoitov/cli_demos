import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FACET_GROUPS } from '@/constants/taxonomy'
import { useCatalogStore } from '@/store/useCatalogStore'
import { useCatalogView } from '../../hooks/useCatalogView'
import { FORMATS } from '../../utils/filter'

export function ActiveFilters() {
  const facets = useCatalogStore((state) => state.facets)
  const formats = useCatalogStore((state) => state.formats)
  const toggleFormat = useCatalogStore((state) => state.toggleFormat)
  const toggleFacet = useCatalogStore((state) => state.toggleFacet)
  const clearFilters = useCatalogStore((state) => state.clearFilters)
  const { activeFilters } = useCatalogView()
  const chips = FACET_GROUPS.flatMap((group) =>
    facets[group.id].map((value) => ({ key: `${group.id}:${value}`, value, remove: () => toggleFacet(group.id, value) })),
  )
  for (const { id, label } of FORMATS) {
    if (formats.includes(id)) chips.push({ key: `format:${id}`, value: label, remove: () => toggleFormat(id) })
  }

  if (activeFilters === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul aria-label="Active filters" className="contents">
        {chips.map(({ key, value, remove }) => (
          <li key={key}>
            <button
              type="button"
              onClick={remove}
              aria-label={`Remove filter ${value}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-sm bg-muted px-2.5 text-[13px] text-foreground hover:bg-secondary-hover"
            >
              {value}
              <X aria-hidden className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="link" size="sm" className="h-7 px-1" onClick={clearFilters}>
        Clear all
      </Button>
    </div>
  )
}
