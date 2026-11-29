type Cruise = { departureDatetime: string; returnDatetime: string; status: string }
type Page = { content: Cruise[]; totalPages: number }

/** Read-only fixture planning: keep the existing demo team free across exploratory runs. */
export async function availableDeparture(read: <T>(path: string) => Promise<T>) {
  const cruises: Cruise[] = []
  let total = 1
  for (let page = 0; page < total; page++) {
    const result = await read<Page>(`/cruise?page=${page}&size=100`)
    if (!Array.isArray(result.content) || !Number.isSafeInteger(result.totalPages) || result.totalPages > 1000) throw new Error('Cannot verify existing cruise calendar')
    total = result.totalPages
    cruises.push(...result.content)
  }
  for (let offset = 180; offset < 900; offset += 3) {
    const date = new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    const endDate = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10)
    const start = Date.parse(`${date}T08:00:00+07:00`)
    const end = Date.parse(`${endDate}T17:00:00+07:00`)
    if (cruises.every(cruise => ['CANCELLED', 'COMPLETED'].includes(cruise.status) || Date.parse(cruise.returnDatetime) <= start || Date.parse(cruise.departureDatetime) >= end)) return date
  }
  throw new Error('No conflict-free demo window found; existing data has not been reset')
}
