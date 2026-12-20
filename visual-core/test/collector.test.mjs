import { test } from 'node:test'
import assert from 'node:assert/strict'
import { speechPlan } from '../providers.mjs'
import { SpeechCollector } from '../live/collector.mjs'

const cue = { id: 'goal_1', text: 'Goal for Harbor. One to nil.', confirmed: true, expiresMs: 1500 }
const plan = speechPlan(cue, 1000)
const ids = { response_id: 'resp_1', item_id: 'msg_1', output_index: 0, content_index: 0 }
const response = { id: 'resp_1', metadata: { cue_id: cue.id } }
const part = { type: 'output_audio', transcript: cue.text }
const item = { id: 'msg_1', type: 'message', role: 'assistant', status: 'completed', content: [part] }
const events = () => structuredClone([
  { type: 'session.created', session: { id: 's1' } },
  { type: 'session.updated', session: { ...plan.setup.session, id: 's1' } },
  { type: 'response.created', response: { ...response, status: 'in_progress' } },
  { type: 'response.output_audio.delta', ...ids, delta: 'AQI=' },
  { type: 'response.output_audio.delta', ...ids, delta: 'AwQ=' },
  { type: 'response.output_audio.done', ...ids },
  { type: 'response.output_audio_transcript.done', ...ids, transcript: cue.text },
  { type: 'response.done', response: { ...response, status: 'completed', output: [item] } }
].map((e, i) => ({ ...e, event_id: 'e_' + i })))

function run(sequence, collector = new SpeechCollector(plan)) {
  for (const event of sequence) {
    const result = collector.push(event, 1100)
    if (result) return result
  }
  return null
}
const expected = { status: 'producer_review', pcm: Buffer.from([1, 2, 3, 4]) }
function reject(sequence) {
  const collector = new SpeechCollector(plan)
  const result = run(sequence, collector)
  assert.equal(result?.status, 'discard')
  assert.equal(result.pcm, undefined)
  assert.ok(result.reason)
  assert.equal(run(events(), collector).status, 'discard')
}

test('collector accepts exact correlated PCM once, after all three completions', () => {
  const collector = new SpeechCollector(plan)
  const seq = events()
  for (const event of seq.slice(0, -1)) assert.equal(collector.push(event, 1000), null)
  assert.deepEqual(collector.push(seq.at(-1), 1001), expected)
  assert.equal(collector.push(seq.at(-1), 1002).status, 'discard')
  const reversed = events()
  ;[reversed[5], reversed[6]] = [reversed[6], reversed[5]]
  assert.deepEqual(run(reversed), expected)
})

test('collector handles envelope events, split transcripts and usage signals', () => {
  for (const type of ['audio', 'output_audio']) {
    const seq = events()
    seq.splice(7, 0,
      { ...ids, type: 'response.content_part.done', part: { type, transcript: cue.text }, event_id: 'p_done' },
      { ...ids, type: 'response.output_item.done', item, event_id: 'i_done' })
    seq.splice(3, 0,
      { type: 'rate_limits.updated', event_id: 'rate' },
      { ...ids, type: 'response.output_item.added', item: { ...item, status: 'in_progress' }, event_id: 'i' },
      { ...ids, type: 'response.content_part.added', part: { type }, event_id: 'p' },
      { ...ids, type: 'response.output_audio_transcript.delta', delta: cue.text.slice(0, 8), event_id: 'd_1' },
      { ...ids, type: 'response.output_audio_transcript.delta', delta: cue.text.slice(8), event_id: 'd_2' })
    assert.deepEqual(run(seq), expected)
  }
})

test('collector rejects invalid, unverified or changed plans', () => {
  for (const value of [null, {}, { ...plan, cue: { ...cue, confirmed: false } },
    { ...plan, event: { type: 'response.create' } }, { ...plan, url: 'ws://example.invalid' }])
    assert.throws(() => new SpeechCollector(value), TypeError)
  const copy = structuredClone(plan)
  const collector = new SpeechCollector(copy)
  copy.cue.text = 'unexpected'
  assert.deepEqual(run(events(), collector), expected)
})

test('collector rejects invalid session, format, cue IDs and response status', () => {
  for (const edit of [
    e => { e[0].session.id = null },
    e => { e[1].session.id = 's2' },
    e => { e[1].session.audio.output.format.rate = 8000 },
    e => { e[1].session.audio.output.format.type = 'audio/pcmu' },
    e => { e[1].session.tools.push({ type: 'function' }) },
    e => { e[2].response.metadata = null },
    e => { e[2].response.status = 'cancelled' },
    e => { e[7].response.metadata = { cue_id: 'other' } },
    e => { e[7].response.status = 'incomplete' },
    e => { e[7].response.status = 'cancelled' },
    e => { e[7].response.id = 'resp_2' },
    e => { e[7].response.output[0].id = 'msg_2' },
    e => { e[7].response.output[0].content[0].transcript = 'Goal for Grove' },
    e => { e[6].transcript = 'Goal for Grove' },
    e => { e[4].type = 'error' },
    e => { e[3] = null }
  ]) {
    const seq = events()
    edit(seq)
    reject(seq)
  }
})

test('collector rejects reordered, cross-response and duplicated events', () => {
  for (const i of [0, 1, 2, 3, 4, 5, 6]) {
    const repeated = events()
    repeated.splice(i, 0, repeated[i])
    reject(repeated)
    if (![3, 4].includes(i)) {
      const skipped = events()
      skipped.splice(i, 1)
      reject(skipped)
    }
  }
  for (const i of [4, 5, 6]) {
    for (const patch of [{ item_id: 'other' }, { response_id: 'other' }, { output_index: 1 },
      { content_index: 1 }, { event_id: '' }, { event_id: 'e_1' }]) {
      const seq = events()
      Object.assign(seq[i], patch)
      reject(seq)
    }
  }
  const after = events()
  ;[after[4], after[5]] = [after[5], after[4]]
  reject(after)
  const noPcm = events()
  noPcm.splice(3, 2)
  reject(noPcm)
})

test('collector rejects malformed base64, partial samples and oversized streams', () => {
  for (const delta of [null, '', 'YQ==', 'Qw=', 'Zm9v', 'AQI=  ', 'AQI@', 'AQJ=', 'A'.repeat(512004)]) {
    const seq = events()
    seq[3].delta = delta
    reject(seq)
  }
  const big = events()
  big[3].delta = Buffer.alloc(384000).toString('base64')
  reject(big)
  const flooded = Array.from({ length: 2049 }, (_, i) => ({ type: 'rate_limits.updated', event_id: 'r' + i }))
  reject(flooded)
})

test('collector drops on clock rollback, expiration, cancellation or an incorrect partial transcript', () => {
  for (const time of [1000, 1500, NaN, Infinity]) {
    const collector = new SpeechCollector(plan)
    const seq = events()
    assert.equal(run(seq.slice(0, -1), collector), null)
    assert.equal(collector.push(seq.at(-1), time).status, 'discard')
  }
  const collector = new SpeechCollector(plan)
  assert.equal(run(events().slice(0, 5), collector), null)
  assert.equal(collector.cancel().status, 'discard')
  assert.equal(run(events().slice(5), collector).status, 'discard')
  for (const delta of ['Grove', 'Goal for']) {
    const seq = events()
    seq.splice(4, 0, { ...ids, type: 'response.output_audio_transcript.delta', delta, event_id: 't1' })
    reject(seq)
  }
})
