import { AdminShell } from '@/shared/ui/admin-shell'
import { PassengerChargeCatalog } from '../components/PassengerChargeForm'
function TaxRateCatalogPageContent() { return <PassengerChargeCatalog kind="tax"/> }

export function TaxRateCatalogPage() { return <AdminShell><TaxRateCatalogPageContent /></AdminShell> }
