import { AdminShell } from '@/shared/ui/admin-shell'
import { PassengerChargeCatalog } from '../components/PassengerChargeForm'
function PortPassengerFeeCatalogPageContent() { return <PassengerChargeCatalog kind="fee"/> }

export function PortPassengerFeeCatalogPage() { return <AdminShell><PortPassengerFeeCatalogPageContent /></AdminShell> }
