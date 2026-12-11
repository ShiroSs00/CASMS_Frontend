import { useSearchParams } from 'react-router'

export const dossierGroups = [
  ['summary', 'Tóm tắt'],
  ['economics', 'Phương án kinh tế'],
  ['workforce', 'Nhân lực và tiến độ'],
  ['coordination', 'Nguồn cung'],
  ['insurance', 'Bảo hiểm'],
  ['placement', 'Vị trí phục vụ và POS'],
  ['schedule', 'Lịch trình'],
  ['program', 'Chương trình'],
  ['menus', 'Menu và giá bán'],
  ['terms', 'Gói, giá phòng và phí'],
  ['windows', 'Nhận đặt chỗ và hướng dẫn'],
  ['regulations', 'Quy định'],
  ['history', 'Lịch sử xét duyệt'],
] as const

export type DossierGroup = typeof dossierGroups[number][0]

export function useCrmDossierNavigation() {
  const [params, setParams] = useSearchParams()
  const value = params.get('dossier')
  const current: DossierGroup = dossierGroups.some(([key]) => key === value) ? (value as DossierGroup) : 'summary'
  return {
    current,
    select: (key: DossierGroup) => {
      const next = new URLSearchParams(params)
      next.set('dossier', key)
      setParams(next, { preventScrollReset: true })
    },
  }
}
