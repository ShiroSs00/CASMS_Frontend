import assert from 'node:assert/strict'
import test from 'node:test'
import { cruiseListProgress } from '../src/features/cruises/model/cruise-status-presentation.ts'
import { cruiseStatusLabels } from '../src/features/cruises/model/cruise-view.ts'
import { preparationProgress, preparationSubmissionReason } from '../src/features/cruises/model/preparation-presentation.ts'

test('publication never implies active sale and stopped sale takes precedence over opening evidence', () => {
  const item = { cruise: { status: 'PUBLISHED', stoppedAt: '2026-11-28', openedForSaleAt: '2026-11-27' }, planStatus: 'APPROVED' }
  assert.equal(cruiseStatusLabels.PUBLISHED, 'Đã công bố')
  const lines = cruiseListProgress(item)
  assert.ok(lines.includes('Đã dừng bán'))
  assert.ok(!lines.some(line => /Đang mở bán|Đang nhận đặt chỗ/.test(line)))
  assert.ok(!lines.some(line => /sẵn sàng/.test(line)))
})
test('plan and readiness remain separate from the cruise and legacy itinerary state', () => {
  const item = { cruise: { status: 'DRAFT' }, itinerary: { status: 'OPEN_FOR_SALE' }, planStatus: 'SUBMITTED', readyStatus: 'INVALIDATED' }
  const lines = cruiseListProgress(item)
  assert.ok(lines.some(line => /Chờ Quản lý vận hành xét duyệt/.test(line)))
  assert.ok(lines.some(line => /đối chiếu lại/.test(line)))
  assert.ok(!lines.some(line => /Đang mở bán|Đã thực hiện mở bán/.test(line)))
  assert.match(cruiseListProgress({ ...item, planStatus: null })[0], /Chưa xác minh/)
})
test('complete dossier data is neither a submission nor an approval', () => {
  const section = { approvalStatus: 'NOT_REVIEWED', submissionStatus: 'NOT_SUBMITTED', dataReadiness: 'READY' }
  assert.equal(preparationProgress(section).label, 'Đang chuẩn bị hồ sơ')
  assert.match(preparationProgress({ ...section, status: 'SUBMITTED', submissionStatus: 'SUBMITTED', dataReadiness: 'INCOMPLETE' }).label, /Chờ Quản lý vận hành/)
  assert.match(preparationProgress({ ...section, approvalStatus: 'STALE' }).label, /đối chiếu lại/)
  assert.match(preparationProgress({ ...section, approvalStatus: 'RETURNED' }).next, /phản hồi/)
})

test('technical submission eligibility is independent from complete data and is not an API failure', () => {
  const section = { sectionCode: 'TECHNICAL_NAUTICAL', status: 'NOT_STARTED', dataReadiness: 'READY', approvalStatus: 'NOT_REVIEWED', submissionStatus: 'NOT_SUBMITTED', submissionBlockReason: 'SECTION_SUBMITTER_ROLE_REQUIRED' }
  assert.equal(preparationProgress(section).label, 'Đang chuẩn bị hồ sơ')
  assert.equal(preparationSubmissionReason(section), 'Quản lý tàu được phân công nộp nhóm xác nhận này.')
  assert.doesNotMatch(preparationSubmissionReason(section), /Không thể hoàn tất|tải lại/i)
  assert.equal(preparationSubmissionReason({ ...section, submissionBlockReason: null }), null)
})
