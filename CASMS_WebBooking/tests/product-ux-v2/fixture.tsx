import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { BookingJourneyProgress } from '../../src/features/booking/components/BookingJourneyProgress'
import { Field, Button } from '../../src/shared/ui/Primitives'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const labels = ['Chọn phòng', 'Thông tin hành khách', 'Xem lại đặt chỗ', 'Hợp đồng và thanh toán']
const stage = Number(new URLSearchParams(location.search).get('stage') ?? 2) as 1 | 2 | 3 | 4
function Fixture() {
  return <main style={{ maxWidth: '64rem', margin: 'auto', padding: 'var(--space-4)' }}>
    <p>Hành trình đặt chỗ · Dữ liệu giả lập</p>
    <BookingJourneyProgress labels={labels} stage={stage} available={3} locked={false} path={step=>`?stage=${step}`} />
    <h1>{labels[stage-1]}</h1>
    <form><Field htmlFor="contact" label="Người liên hệ" hint="Nhập tên đầy đủ"><input id="existing-contact" defaultValue="Nguyễn An" /></Field><Button>Tiếp tục</Button></form>
  </main>
}
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{path:'*',element:<Fixture/>}])}/> )
