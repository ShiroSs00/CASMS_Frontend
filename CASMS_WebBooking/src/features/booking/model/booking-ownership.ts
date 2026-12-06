export type BookingOwnershipAccess = {
  status: string
  userId: string | null
  roles: readonly string[]
}

/**
 * Verifies that the authenticated customer session is the primary owner
 * (bookedByUserId) of the given booking according to the Backend contract.
 * Never infers ownership from PASSENGER role alone, email, bookingReference,
 * or passenger-level IDs.
 */
export function isVerifiedBookingOwner(
  access: BookingOwnershipAccess,
  bookedByUserId: string | null | undefined,
): boolean {
  return (
    access.status === 'ready'
    && access.roles.includes('PASSENGER')
    && Boolean(access.userId)
    && Boolean(bookedByUserId)
    && access.userId === bookedByUserId
  )
}
