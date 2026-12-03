import {
  STAFF_WORKSPACES,
  workspaceFromPathname,
  type StaffWorkspaceId,
} from './workspace-registry'

export type QueryValue = string | number | boolean | null | undefined
export type QueryRecord = Record<string, QueryValue>

export function encodeSegment(value: string): string {
  return encodeURIComponent(value)
}

export function buildUrl(path: string, query?: QueryRecord, hash?: string): string {
  const params = new URLSearchParams()
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue
      params.set(key, String(value))
    }
  }
  const qs = params.toString()
  const cleanHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : ''
  return `${path}${qs ? `?${qs}` : ''}${cleanHash}`
}

export const routes = {
  login: (query?: { returnTo?: string | null; reason?: string | null }) =>
    buildUrl('/login', query),

  admin: {
    root: () => '/admin',
    system: (query?: QueryRecord) => buildUrl('/admin/system', query),
    shipTypes: {
      list: (query?: QueryRecord) => buildUrl('/admin/ship-types', query),
      new: (query?: QueryRecord) => buildUrl('/admin/ship-types/new', query),
      detail: (typeId: string, query?: QueryRecord) =>
        buildUrl(`/admin/ship-types/${encodeSegment(typeId)}`, query),
      edit: (typeId: string, query?: QueryRecord) =>
        buildUrl(`/admin/ship-types/${encodeSegment(typeId)}/edit`, query),
    },
    shipImport: (query?: QueryRecord) => buildUrl('/admin/ship-import', query),
    ships: {
      list: (query?: QueryRecord) => buildUrl('/admin/ships', query),
      detail: (shipId: string, query?: QueryRecord) =>
        buildUrl(`/admin/ships/${encodeSegment(shipId)}`, query),
      edit: (shipId: string, query?: QueryRecord) =>
        buildUrl(`/admin/ships/${encodeSegment(shipId)}/edit`, query),
    },
    shipModels: (query?: QueryRecord) => buildUrl('/admin/ship-models', query),
    fleetDashboard: (query?: QueryRecord) => buildUrl('/admin/fleet-dashboard', query),
  },

  shipManagement: {
    root: () => '/ship-management',
    ships: {
      list: (query?: QueryRecord) => buildUrl('/ship-management/ships', query),
      new: (query?: QueryRecord) => buildUrl('/ship-management/ships/new', query),
      detail: (shipId: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/ships/${encodeSegment(shipId)}`, query),
      edit: (shipId: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/ships/${encodeSegment(shipId)}/edit`, query),
      regulations: (shipId: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/ships/${encodeSegment(shipId)}/regulations`, query),
    },
    shipTypes: {
      detail: (typeId: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/ship-types/${encodeSegment(typeId)}`, query),
    },
    decks: {
      list: (query?: QueryRecord) => buildUrl('/ship-management/decks', query),
      new: (query?: QueryRecord) => buildUrl('/ship-management/decks/new', query),
      detail: (id: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/decks/${encodeSegment(id)}`, query),
      edit: (id: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/decks/${encodeSegment(id)}/edit`, query),
    },
    cabins: {
      list: (query?: QueryRecord) => buildUrl('/ship-management/cabins', query),
      new: (query?: QueryRecord) => buildUrl('/ship-management/cabins/new', query),
      detail: (id: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/cabins/${encodeSegment(id)}`, query),
      edit: (id: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/cabins/${encodeSegment(id)}/edit`, query),
    },
    shipModels: (query?: QueryRecord) => buildUrl('/ship-management/ship-models', query),
    fleetDashboard: (query?: QueryRecord) => buildUrl('/ship-management/fleet-dashboard', query),
    preparation: {
      list: (query?: QueryRecord) => buildUrl('/ship-management/preparation', query),
      detail: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/ship-management/preparation/${encodeSegment(cruiseId)}`, query),
    },
    serviceLocations: (query?: QueryRecord) => buildUrl('/ship-management/service-locations', query),
    staffingReviews: (query?: QueryRecord) => buildUrl('/ship-management/staffing-reviews', query),
  },

  cruiseManagement: {
    root: () => '/cruise-management',
    trips: {
      list: (query?: QueryRecord) => buildUrl('/cruise-management/trips', query),
      new: (query?: QueryRecord) => buildUrl('/cruise-management/trips/new', query),
      geography: (query?: QueryRecord) => buildUrl('/cruise-management/trips/geography', query),
      info: (tripId: string, query?: QueryRecord) =>
        buildUrl(`/cruise-management/trips/${encodeSegment(tripId)}/info`, query),
      schedule: (tripId: string, query?: QueryRecord) =>
        buildUrl(`/cruise-management/trips/${encodeSegment(tripId)}/schedule`, query),
    },
    cruises: {
      list: (query?: QueryRecord) => buildUrl('/cruise-management/cruises', query),
      new: (query?: QueryRecord) => buildUrl('/cruise-management/cruises/new', query),
      detail: (cruiseId: string, query?: QueryRecord, hash?: string) =>
        buildUrl(`/cruise-management/cruises/${encodeSegment(cruiseId)}`, query, hash),
      edit: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/cruise-management/cruises/${encodeSegment(cruiseId)}/edit`, query),
      regulations: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/cruise-management/cruises/${encodeSegment(cruiseId)}/regulations`, query),
    },
    itineraryHistory: (query?: QueryRecord) => buildUrl('/cruise-management/itinerary-history', query),
  },

  asm: {
    root: () => '/asm',
    preparation: {
      list: (query?: QueryRecord) => buildUrl('/asm/preparation', query),
      detail: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/asm/preparation/${encodeSegment(cruiseId)}`, query),
      program: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/asm/preparation/${encodeSegment(cruiseId)}/program`, query),
      locations: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/asm/preparation/${encodeSegment(cruiseId)}/locations`, query),
      packages: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/asm/preparation/${encodeSegment(cruiseId)}/packages`, query),
      handoff: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/asm/preparation/${encodeSegment(cruiseId)}/handoff`, query),
    },
    programs: {
      list: (query?: QueryRecord) => buildUrl('/asm/programs', query),
      detail: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/asm/programs/${encodeSegment(cruiseId)}`, query),
      activity: (cruiseId: string, activityId: string, query?: QueryRecord) =>
        buildUrl(`/asm/programs/${encodeSegment(cruiseId)}/activities/${encodeSegment(activityId)}`, query),
      activityEdit: (cruiseId: string, activityId: string, query?: QueryRecord) =>
        buildUrl(`/asm/programs/${encodeSegment(cruiseId)}/activities/${encodeSegment(activityId)}/edit`, query),
      excursion: (cruiseId: string, excursionId: string, query?: QueryRecord) =>
        buildUrl(`/asm/programs/${encodeSegment(cruiseId)}/excursions/${encodeSegment(excursionId)}`, query),
      excursionEdit: (cruiseId: string, excursionId: string, query?: QueryRecord) =>
        buildUrl(`/asm/programs/${encodeSegment(cruiseId)}/excursions/${encodeSegment(excursionId)}/edit`, query),
      groups: (cruiseId: string, excursionId: string, query?: QueryRecord) =>
        buildUrl(`/asm/programs/${encodeSegment(cruiseId)}/excursions/${encodeSegment(excursionId)}/groups`, query),
      groupNew: (cruiseId: string, excursionId: string, query?: QueryRecord) =>
        buildUrl(`/asm/programs/${encodeSegment(cruiseId)}/excursions/${encodeSegment(excursionId)}/groups/new`, query),
      groupDetail: (cruiseId: string, excursionId: string, groupId: string, query?: QueryRecord) =>
        buildUrl(
          `/asm/programs/${encodeSegment(cruiseId)}/excursions/${encodeSegment(excursionId)}/groups/${encodeSegment(groupId)}`,
          query,
        ),
      groupEdit: (cruiseId: string, excursionId: string, groupId: string, query?: QueryRecord) =>
        buildUrl(
          `/asm/programs/${encodeSegment(cruiseId)}/excursions/${encodeSegment(excursionId)}/groups/${encodeSegment(groupId)}/edit`,
          query,
        ),
    },
    catalog: {
      services: {
        list: (query?: QueryRecord) => buildUrl('/asm/catalog/services', query),
        new: (query?: QueryRecord) => buildUrl('/asm/catalog/services/new', query),
        detail: (id: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/services/${encodeSegment(id)}`, query),
        edit: (id: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/services/${encodeSegment(id)}/edit`, query),
      },
      products: {
        list: (query?: QueryRecord) => buildUrl('/asm/catalog/products', query),
        new: (query?: QueryRecord) => buildUrl('/asm/catalog/products/new', query),
        detail: (id: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/products/${encodeSegment(id)}`, query),
        edit: (id: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/products/${encodeSegment(id)}/edit`, query),
      },
      activities: {
        list: (query?: QueryRecord) => buildUrl('/asm/catalog/activities', query),
        new: (query?: QueryRecord) => buildUrl('/asm/catalog/activities/new', query),
        detail: (activityId: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/activities/${encodeSegment(activityId)}`, query),
        edit: (activityId: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/activities/${encodeSegment(activityId)}/edit`, query),
      },
      excursions: {
        list: (query?: QueryRecord) => buildUrl('/asm/catalog/excursions', query),
        new: (query?: QueryRecord) => buildUrl('/asm/catalog/excursions/new', query),
        detail: (excursionId: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/excursions/${encodeSegment(excursionId)}`, query),
        edit: (excursionId: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/excursions/${encodeSegment(excursionId)}/edit`, query),
      },
      tourGroups: {
        list: (query?: QueryRecord) => buildUrl('/asm/catalog/tour-groups', query),
        new: (query?: QueryRecord) => buildUrl('/asm/catalog/tour-groups/new', query),
        detail: (groupId: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/tour-groups/${encodeSegment(groupId)}`, query),
        edit: (groupId: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/tour-groups/${encodeSegment(groupId)}/edit`, query),
      },
      servicePackages: {
        list: (query?: QueryRecord) => buildUrl('/asm/catalog/service-packages', query),
        new: (query?: QueryRecord) => buildUrl('/asm/catalog/service-packages/new', query),
        detail: (id: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/service-packages/${encodeSegment(id)}`, query),
        edit: (id: string, query?: QueryRecord) =>
          buildUrl(`/asm/catalog/service-packages/${encodeSegment(id)}/edit`, query),
      },
      cruisePackageTemplates: (query?: QueryRecord) =>
        buildUrl('/asm/catalog/cruise-package-templates', query),
    },
    suppliers: {
      list: (query?: QueryRecord) => buildUrl('/asm/suppliers', query),
      new: (query?: QueryRecord) => buildUrl('/asm/suppliers/new', query),
      detail: (supplierId: string, query?: QueryRecord) =>
        buildUrl(`/asm/suppliers/${encodeSegment(supplierId)}`, query),
      edit: (supplierId: string, query?: QueryRecord) =>
        buildUrl(`/asm/suppliers/${encodeSegment(supplierId)}/edit`, query),
    },
    packageAssignments: (query?: QueryRecord) => buildUrl('/asm/package-assignments', query),
    activityRegistrations: (query?: QueryRecord) => buildUrl('/asm/activity-registrations', query),
  },

  hr: {
    root: () => '/hr',
    employees: (query?: QueryRecord) => buildUrl('/hr/employees', query),
    staffing: {
      list: (query?: QueryRecord) => buildUrl('/hr/staffing', query),
      detail: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/hr/staffing/${encodeSegment(cruiseId)}`, query),
    },
  },

  operations: {
    root: () => '/operations',
    reviews: {
      list: (query?: QueryRecord) => buildUrl('/operations/reviews', query),
      detail: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/operations/reviews/${encodeSegment(cruiseId)}`, query),
    },
    staffingReviews: (query?: QueryRecord) => buildUrl('/operations/staffing-reviews', query),
    cruises: {
      list: (query?: QueryRecord) => buildUrl('/operations/cruises', query),
      detail: (cruiseId: string, query?: QueryRecord, hash?: string) =>
        buildUrl(`/operations/cruises/${encodeSegment(cruiseId)}`, query, hash),
      regulations: (cruiseId: string, query?: QueryRecord) =>
        buildUrl(`/operations/cruises/${encodeSegment(cruiseId)}/regulations`, query),
    },
    issues: {
      list: (query?: QueryRecord) => buildUrl('/operations/issues', query),
      new: (query?: QueryRecord) => buildUrl('/operations/issues/new', query),
      detail: (issueId: string, query?: QueryRecord) =>
        buildUrl(`/operations/issues/${encodeSegment(issueId)}`, query),
      edit: (issueId: string, query?: QueryRecord) =>
        buildUrl(`/operations/issues/${encodeSegment(issueId)}/edit`, query),
    },
    ports: {
      list: (query?: QueryRecord) => buildUrl('/operations/ports', query),
      new: (query?: QueryRecord) => buildUrl('/operations/ports/new', query),
      detail: (portId: string, query?: QueryRecord) =>
        buildUrl(`/operations/ports/${encodeSegment(portId)}`, query),
      edit: (portId: string, query?: QueryRecord) =>
        buildUrl(`/operations/ports/${encodeSegment(portId)}/edit`, query),
    },
    destinations: {
      list: (query?: QueryRecord) => buildUrl('/operations/destinations', query),
      new: (query?: QueryRecord) => buildUrl('/operations/destinations/new', query),
      detail: (destinationId: string, query?: QueryRecord) =>
        buildUrl(`/operations/destinations/${encodeSegment(destinationId)}`, query),
      edit: (destinationId: string, query?: QueryRecord) =>
        buildUrl(`/operations/destinations/${encodeSegment(destinationId)}/edit`, query),
    },
    regulations: {
      list: (query?: QueryRecord) => buildUrl('/operations/regulations', query),
      new: (query?: QueryRecord) => buildUrl('/operations/regulations/new', query),
      detail: (regulationId: string, query?: QueryRecord) =>
        buildUrl(`/operations/regulations/${encodeSegment(regulationId)}`, query),
      edit: (regulationId: string, query?: QueryRecord) =>
        buildUrl(`/operations/regulations/${encodeSegment(regulationId)}/edit`, query),
    },
    shipRegulations: (shipId: string, query?: QueryRecord) =>
      buildUrl(`/operations/ships/${encodeSegment(shipId)}/regulations`, query),
    itineraryHistory: (query?: QueryRecord) => buildUrl('/operations/itinerary-history', query),
    passengerTracking: (query?: QueryRecord) => buildUrl('/operations/passenger-tracking', query),
  },

  bookingAgent: {
    root: () => '/booking-agent',
    bookings: {
      list: (query?: QueryRecord) => buildUrl('/booking-agent/bookings', query),
      lookup: (query?: QueryRecord) => buildUrl('/booking-agent/bookings/lookup', query),
      cruises: (query?: QueryRecord) => buildUrl('/booking-agent/bookings/cruises', query),
      new: (query?: QueryRecord) => buildUrl('/booking-agent/bookings/new', query),
      detail: (bookingId: string, query?: QueryRecord) =>
        buildUrl(`/booking-agent/bookings/${encodeSegment(bookingId)}`, query),
    },
    checkin: (query?: QueryRecord) => buildUrl('/booking-agent/checkin', query),
  },

  onboardStaff: {
    root: () => '/onboard-staff',
    serviceRequests: {
      list: (query?: QueryRecord) => buildUrl('/onboard-staff/service-requests', query),
      new: (query?: QueryRecord) => buildUrl('/onboard-staff/service-requests/new', query),
      detail: (id: string, query?: QueryRecord) =>
        buildUrl(`/onboard-staff/service-requests/${encodeSegment(id)}`, query),
      edit: (id: string, query?: QueryRecord) =>
        buildUrl(`/onboard-staff/service-requests/${encodeSegment(id)}/edit`, query),
    },
    activities: {
      list: (query?: QueryRecord) => buildUrl('/onboard-staff/activities', query),
      detail: (activityId: string, query?: QueryRecord) =>
        buildUrl(`/onboard-staff/activities/${encodeSegment(activityId)}`, query),
    },
    excursions: {
      list: (query?: QueryRecord) => buildUrl('/onboard-staff/excursions', query),
      detail: (excursionId: string, query?: QueryRecord) =>
        buildUrl(`/onboard-staff/excursions/${encodeSegment(excursionId)}`, query),
    },
    tourGroups: {
      list: (query?: QueryRecord) => buildUrl('/onboard-staff/tour-groups', query),
      detail: (groupId: string, query?: QueryRecord) =>
        buildUrl(`/onboard-staff/tour-groups/${encodeSegment(groupId)}`, query),
    },
    activityRegistrations: (query?: QueryRecord) =>
      buildUrl('/onboard-staff/activity-registrations', query),
  },

  finance: {
    root: () => '/finance',
    transactions: (query?: QueryRecord) => buildUrl('/finance/transactions', query),
    bookings: {
      list: (query?: QueryRecord) => buildUrl('/finance/bookings', query),
      detail: (bookingId: string, query?: QueryRecord) =>
        buildUrl(`/finance/bookings/${encodeSegment(bookingId)}`, query),
    },
  },

  checkin: {
    root: (query?: QueryRecord) => buildUrl('/checkin', query),
    bookings: {
      list: (query?: QueryRecord) => buildUrl('/checkin/bookings', query),
      detail: (bookingId: string, query?: QueryRecord) =>
        buildUrl(`/checkin/bookings/${encodeSegment(bookingId)}`, query),
    },
    passengerTracking: (query?: QueryRecord) => buildUrl('/checkin/passenger-tracking', query),
  },

  customerService: {
    root: () => '/customer-service',
    bookings: {
      list: (query?: QueryRecord) => buildUrl('/customer-service/bookings', query),
      detail: (bookingId: string, query?: QueryRecord) =>
        buildUrl(`/customer-service/bookings/${encodeSegment(bookingId)}`, query),
    },
    serviceRequests: {
      list: (query?: QueryRecord) => buildUrl('/customer-service/service-requests', query),
      detail: (id: string, query?: QueryRecord) =>
        buildUrl(`/customer-service/service-requests/${encodeSegment(id)}`, query),
    },
    issues: {
      list: (query?: QueryRecord) => buildUrl('/customer-service/issues', query),
      detail: (issueId: string, query?: QueryRecord) =>
        buildUrl(`/customer-service/issues/${encodeSegment(issueId)}`, query),
    },
  },
} as const

/**
 * Helper for shared feature components (e.g. ShipDetailPage, BookingList, ActivityDetailPage)
 * to resolve their workspace prefix based on the current active route pathname.
 */
export function activeWorkspacePrefix(pathname: string, fallback: StaffWorkspaceId): string {
  const ws = workspaceFromPathname(pathname) ?? fallback
  return STAFF_WORKSPACES[ws].prefix
}
