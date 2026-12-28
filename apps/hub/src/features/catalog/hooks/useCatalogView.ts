import { useMemo } from 'react'
import { CATALOG } from '@/lib/content'
import { hasWorkshop } from '@/features/workshop/utils/workshops'
import { useCatalogStore } from '@/store/useCatalogStore'
import { activeFilterCount, categoryCounts, facetCounts, filterCatalog, workshopCount } from '../utils/filter'

export function useCatalogView() {
  const category = useCatalogStore((state) => state.category)
  const facets = useCatalogStore((state) => state.facets)
  const withWorkshop = useCatalogStore((state) => state.withWorkshop)

  return useMemo(() => {
    const filters = { category, facets, withWorkshop }
    return {
      results: filterCatalog(CATALOG, filters),
      total: CATALOG.length,
      activeFilters: activeFilterCount(filters),
      facetCounts: facetCounts(CATALOG, filters),
      categoryCounts: categoryCounts(CATALOG, filters),
      workshopCount: workshopCount(CATALOG, filters),
      hasWorkshops: CATALOG.some((entry) => hasWorkshop(entry.id)),
      // Category pills list only categories that have at least one demo in the catalog.
      categories: [...new Set(CATALOG.map((entry) => entry.content.taxonomy.category))],
    }
  }, [category, facets, withWorkshop])
}
