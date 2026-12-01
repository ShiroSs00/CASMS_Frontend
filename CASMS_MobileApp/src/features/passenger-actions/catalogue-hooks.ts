import { useMemo } from 'react';
import { passengerApi, usePassengerQuery } from './passenger-hooks';
import { catalogueSchedules, catalogueServices, passengerCataloguePermissions } from './synced-contracts';

/** Canonical shared Passenger catalogue query for the Active Voyage scope. */
export function usePassengerCatalogue({
  bookingId,
  bookingPassengerId,
  cruiseId,
  enabled = true,
}: {
  bookingId?: string;
  bookingPassengerId: string;
  cruiseId: string;
  enabled?: boolean;
}) {
  const query = usePassengerQuery(
    ['passenger-catalogue', bookingId ?? '', bookingPassengerId, cruiseId],
    signal => passengerApi.passengerCatalogue(bookingPassengerId, cruiseId, signal),
    passengerCataloguePermissions,
    enabled && !!bookingPassengerId && !!cruiseId,
  );
  const services = useMemo(
    () => (query.data ? catalogueServices(query.data) : undefined),
    [query.data],
  );
  return { ...query, services };
}

/** Derives service detail and schedules from the shared canonical catalogue without duplicate GET requests. */
export function usePassengerServiceDetail({
  bookingId,
  bookingPassengerId,
  cruiseId,
  serviceId,
  enabled = true,
}: {
  bookingId?: string;
  bookingPassengerId: string;
  cruiseId: string;
  serviceId: string;
  enabled?: boolean;
}) {
  const catalogue = usePassengerCatalogue({
    bookingId,
    bookingPassengerId,
    cruiseId,
    enabled: enabled && !!serviceId,
  });
  const service = useMemo(
    () => catalogue.services?.find(row => row.id === serviceId),
    [catalogue.services, serviceId],
  );
  const schedules = useMemo(
    () => (catalogue.data && serviceId ? catalogueSchedules(catalogue.data, serviceId) : undefined),
    [catalogue.data, serviceId],
  );
  return { ...catalogue, service, schedules };
}
