import assert from 'node:assert/strict'
import test from 'node:test'
import { createScheduleValidator, reportMatchesVersion, scheduleValidationKey } from '../../src/features/trip-planning/model/schedule-validation.ts'

const version = { versionId: 'draft', revision: 3 }
const report = { ...version, validForSubmit: true, violations: [], deferredChecks: [] }

test('duplicate requests for the same editor generation share one network call', async () => {
  let count = 0
  const gateway = { validate: async () => { count++; return report } }
  const validate = createScheduleValidator()
  const key = scheduleValidationKey(version, 0)
  const first = validate(gateway, version, key)
  assert.equal(validate(gateway, version, key), first)
  assert.equal(await first, report)
  assert.equal(count, 1)
})

test('old revisions or another version cannot satisfy a current report', () => {
  assert.equal(reportMatchesVersion(report, version), true)
  assert.equal(reportMatchesVersion(report, { ...version, revision: 4 }), false)
  assert.equal(reportMatchesVersion(report, { ...version, versionId: 'another' }), false)
  assert.notEqual(scheduleValidationKey(version, 0), scheduleValidationKey(version, 1))
})

test('a failed check releases its key for contextual retry', async () => {
  const validate = createScheduleValidator()
  const key = scheduleValidationKey(version, 0)
  await assert.rejects(validate({ validate: async () => { throw new Error('offline') } }, version, key))
  assert.equal(await validate({ validate: async () => report }, version, key), report)
})

test('a new editor generation can check without waiting for an older request', async () => {
  const validate = createScheduleValidator()
  let resolveOld
  const oldReport = new Promise(resolve => { resolveOld = resolve })
  const old = validate({ validate: () => oldReport }, version, scheduleValidationKey(version, 0))
  const latest = { ...version, revision: 4 }
  const latestReport = { ...report, revision: 4 }
  assert.equal(await validate({ validate: async () => latestReport }, latest, scheduleValidationKey(latest, 1)), latestReport)
  resolveOld(report)
  assert.equal(reportMatchesVersion(await old, latest), false)
})
import { createScheduleTemplate } from '../../src/features/trip-planning/model/schedule-validation.ts'

test('template creation validates and finalizes the revision returned by save', async () => {
  const version = { versionId:'draft', revision:3, status:'DRAFT' }
  const operations = []
  const result = await createScheduleTemplate({
    validate: async target => { operations.push(['validate',target.revision]); return { ...target, validForSubmit:true, violations:[] } },
    action: async (target, action) => { operations.push([action,target.revision]); return { ...target, status:'PUBLISHED' } },
  }, async () => { operations.push(['save',3]); return version })
  assert.deepEqual(operations, [['save',3],['validate',3],['finalize',3]])
  assert.equal(result.version.status,'PUBLISHED')
})

test('template creation stops after rejected save, stale reports, blocks and transport errors', async () => {
  const version = { versionId:'draft', revision:3 }
  const valid = { ...version, validForSubmit:true, violations:[] }
  const never = () => assert.fail('Finalize must not be called')
  const rejected = new Error('save rejected')
  await assert.rejects(createScheduleTemplate({validate:never,action:never}, async()=>{throw rejected}), rejected)
  await assert.rejects(createScheduleTemplate({validate:async()=>({...valid,revision:2}),action:never}, async()=>version), {code:'STALE_VALIDATION'})
  assert.ok((await createScheduleTemplate({validate:async()=>({...valid,validForSubmit:false}),action:never}, async()=>version)).report)
  await assert.rejects(createScheduleTemplate({validate:async()=>{throw new Error('network')},action:never}, async()=>version), /network/)
  await assert.rejects(createScheduleTemplate({validate:async()=>valid,action:async()=>{throw new Error('network')}}, async()=>version), {code:'FINALIZE_UNCERTAIN'})
})
