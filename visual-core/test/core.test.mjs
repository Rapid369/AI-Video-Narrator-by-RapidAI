import test from 'node:test'
import assert from 'node:assert/strict'
import {Stream, Centroid, W, MAX_AGE, consult, estimate, ballCenters} from '../core.mjs'
import {work, soccer, timeline, demonstration, cases} from '../samples.mjs'
import {preview} from '../bridge.mjs'

const answers = {
  manual: 'Retyped', goal: 'Time spent', system: 'QuickBooks',
  count: 60, minutes: 4, owner: 'Bookkeeper'
}
const shop = () => new Stream('work', 'demo-shop')
const field = () => new Stream('soccer', 'demo-field')
const push = (s, f, delay = 0) => s.push(f, f.t + delay)
function playThrough(t, scenario = 'overturned') {
  const s = field()
  for (let n = 0; n <= t; n += 100) push(s, soccer(n, scenario))
  return s
}

test('scope rejects unmarked, cross-session and wrong-mode frames before reading pixels', () => {
  assert.throws(() => new Stream('other', 'demo-test'))
  assert.throws(() => new Stream('work', 'client-1'))
  const s = shop(), f = work(0)
  for (const patch of [{synthetic: false}, {synthetic: undefined}, {session: 'demo-other'}, {mode: 'soccer'}])
    assert.throws(() => push(s, {...f, ...patch}), /scope/)
  assert.equal(s.last, -1)
  assert.equal(push(s, f).kind, 'source')
})

test('invalid time, format, size and unknown play fail closed', () => {
  const s = shop(), f = work(0)
  for (const patch of [{t: -1}, {t: 1.5}, {pixels: null}, {pixels: new Uint8Array(f.pixels)},
                        {pixels: f.pixels.slice(4)}]) assert.throws(() => push(s, {...f, ...patch}))
  assert.throws(() => s.push(work(100), 99))
  assert.throws(() => s.push(f, Infinity))
  assert.throws(() => soccer(0, 'unknown'))
  assert.equal(s.last, -1)
})

test('repeated and reordered frames have no effect, stop wipes session state', () => {
  const s = playThrough(2800)
  for (const t of [2800, 2600]) assert.equal(push(s, soccer(t)).kind, 'ignored')
  assert.equal(s.log.filter(e => e.confirmed).length, 1)
  assert.equal(s.score, 1)
  s.stop()
  assert.equal(s.log.length + s.used.size + s.score + s.track.history.length, 0)
  assert.equal(s.goal, null)
  assert.throws(() => push(s, soccer(2900)))
  const w = shop()
  push(w, work(0))
  push(w, work(100, '0123', ''))
  push(w, work(200, '0123', '0123'))
  w.stop()
  assert.equal(w.source, null)
  assert.equal(w.match, null)
})

test('work matches a later transfer once, preserves leading zeros and never logs record digits', () => {
  const s = shop()
  assert.equal(push(s, work(0, '0012', '0012')).kind, 'idle')
  assert.equal(push(s, work(100, '0012', '')).kind, 'source')
  assert.equal(push(s, work(200, '0012', '0021')).kind, 'mismatch')
  const m = push(s, work(300, '0012', '0012'))
  assert.deepEqual(m, {kind: 'match', id: 'demo-shop:300', sourceAt: 100, t: 300})
  assert.deepEqual(push(s, work(400, '0012', '0012')), m)
  assert.equal(s.log.filter(e => e.kind === 'match').length, 1)
  assert.doesNotMatch(JSON.stringify(s.log), /0012|0021|pixels/)
  assert.equal(push(s, work(500, '4821', '4821')).kind, 'idle')
  assert.equal(s.match, null)
  assert.equal(demonstration().t, 1400)
})

test('unreadable source, missing replay flag, stale frame, cut or gap invalidates evidence', () => {
  for (const [f, delay, kind] of [
    [work(100, '', ''), 0, 'unreadable'],
    [{...work(100), replay: undefined}, 0, 'replay'],
    [work(100), MAX_AGE + 1, 'stale'],
    [{...work(100, '4821', '4821'), cut: true}, 0, 'idle'],
    [work(300, '4821', '4821'), 0, 'idle']
  ]) {
    const s = shop()
    assert.equal(push(s, work(0), MAX_AGE).kind, 'source')
    assert.equal(push(s, f, delay).kind, kind)
    assert.equal(push(s, work(500, '4821', '4821')).kind, 'idle')
    assert.equal(s.match, null)
  }
})

test('a damaged or partial destination is never a blank origin for evidence', () => {
  const damaged = work(0, '4821', '4821')
  damaged.pixels[(78 * W + 218) * 4 + 3] = 0
  for (const first of [damaged, work(0, '4821', '48')]) {
    const s = shop()
    assert.notEqual(push(s, first).kind, 'source')
    assert.notEqual(push(s, work(100, '4821', '4821')).kind, 'match')
    assert.equal(s.match, null)
  }
})

test('a missing, malformed, or mistimed match ID cannot authorize a draft', () => {
  const m = demonstration()
  for (const f of [{kind: 'match'}, {...m, id: undefined}, {...m, id: 'demo-shop:500'},
                   {...m, id: 'private:1400'}, {...m, sourceAt: m.t}, {...m, sourceAt: -1}])
    assert.equal(consult(f, answers).status, 'observe')
})

test('consultant requests evidence first, then asks one question per missing field', () => {
  for (const f of [null, {kind: 'mismatch'}, {kind: 'source'}])
    assert.equal(consult(f, answers).status, 'observe')
  const match = demonstration(), collected = {}
  for (const [key, value] of Object.entries(answers)) {
    const step = consult(match, collected)
    assert.equal(step.status, 'ask')
    assert.equal(step.key, key)
    assert.ok(step.question.endsWith('?'))
    collected[key] = value
  }
  const automatic = consult(match, {...answers, manual: 'Automatic'})
  const unsure = consult(match, {...answers, manual: 'Unsure'})
  for (const x of [automatic, unsure]) {
    assert.equal(x.status, 'clarify')
    assert.equal(x.draft, undefined)
  }
  assert.match(automatic.question, /exception/)
  assert.match(unsure.question, /repeat/)
})

test('client-specific pilot and review controls stay tied to evidence', () => {
  const match = demonstration()
  const result = consult(match, answers)
  assert.equal(result.status, 'draft')
  assert.equal(result.facts.length, 6)
  const d = result.draft
  assert.equal(d.evidence, match.id)
  assert.match(d.status, /Internal draft.*review/)
  assert.match(d.pilot, /QuickBooks/)
  assert.match(d.control, /Bookkeeper.*No automatic posting or sending/)
  assert.match(d.baseline, /4 staff hours.*Measure savings/)
  assert.match(d.measure, /median handling/)
  assert.match(d.unknowns, /No price or delivery date/)
  const other = consult(match, {...answers, goal: 'Entry errors', owner: 'Office manager',
    system: 'A spreadsheet', count: 10, minutes: 5}).draft
  assert.match(other.baseline, /0\.8 staff hours/)
  assert.match(other.pilot, /import sheet/)
  assert.match(other.measure, /mismatches/)
  assert.match(other.control, /Office manager/)
  assert.match(consult(match, {...answers, system: 'Another system'}).draft.pilot, /CSV/)
})

test('reject invalid quantities and unrecognized answers', () => {
  const match = demonstration()
  for (const patch of [{manual: 'Yes'}, {goal: null}, {system: 'Run code'}, {owner: 'AI'},
                        {count: '3'}, {count: 0}, {count: 50001}, {minutes: 0.1}, {minutes: 481}])
    assert.throws(() => consult(match, {...answers, ...patch}), /invalid answer/)
})

test('pixel tracking rejects ambiguity and resets after lost ball', () => {
  assert.deepEqual(ballCenters(soccer(0).pixels), [[98, 90]])
  assert.deepEqual(ballCenters(soccer(2500).pixels), [])
  const c = new Centroid()
  assert.equal(c.select([[5, 5], [20, 10]]), null)
  c.select([[5, 5]])
  assert.deepEqual(c.select([[55, 50], [6, 5]]), [6, 5])
  assert.equal(c.select([[6, 4], [6, 6]]), null)
  assert.equal(c.history.length, 0)
  for (let x = 0; x < 9; x++) c.select([[x, 0]])
  assert.equal(c.history.length, 5)
  assert.equal(c.select([]), null)
  assert.equal(c.history.length, 0)
})

const goal = {id: 'demo-field:2800', startMs: 2800, endMs: 5800, text: 'Goal for Harbor. One to nil.'}
const correction = {id: 'demo-field:8800', startMs: 8800, endMs: 11800, text: 'Correction. No goal. Still nil nil.'}
const expected = {confirmed: [goal], unconfirmed: [], overturned: [goal, correction], wide: [], replay: [], conflict: []}
test('every fixture is represented in the independent expected cue table', () => {
  assert.deepEqual([...cases].sort(), Object.keys(expected).sort())
})
for (const [scenario, expectedCues] of Object.entries(expected)) {
  test('soccer ' + scenario + ' produces exact timed cues and final score', () => {
    const {frames, cues} = timeline(scenario)
    assert.equal(frames.length, 125)
    assert.deepEqual(cues, expectedCues)
    assert.equal(frames.at(-1).score, scenario === 'confirmed' ? 1 : 0)
    assert.equal(frames.filter(f => f.event.confirmed).length, cues.length)
    assert.equal(frames.some(f => f.t >= 5600 && f.t < 8000 && f.event.confirmed), false)
    if (expectedCues.length) {
      const {event} = frames[28]
      assert.equal(frames[22].event.kind, 'crossing')
      assert.equal(frames[26].event.kind, 'hold')
      assert.equal(event.crossing, frames[22].event.id)
      assert.equal(event.delay, 600)
      assert.equal(event.expiresMs, event.t + 2500)
      assert.equal(frames[28].score, 1)
    }
    if (scenario === 'overturned') assert.equal(frames[88].event.ref, goal.id)
  })
}

test('scorer trust, event time, score, team and ID must all agree', () => {
  const f = soccer(2800)
  for (const patch of [{source: 'chat'}, {session: 'demo-other'}, {at: 2801}, {at: 2449},
                        {score: '01'}, {team: 'Away'}, {id: ''}, {type: 'overturn'}]) {
    const s = playThrough(2700)
    const e = push(s, {...f, official: {...f.official, ...patch}})
    assert.equal(e.kind, 'hold')
    assert.equal(s.score, 0)
    assert.equal(s.waiting, null)
    // Fresh scorer envelopes burn their ID even on a bad score or team.
    if (['score', 'team', 'type'].some(k => k in patch)) {
      assert.ok(s.used.has(f.official.id))
      assert.ok(!push(s, {...soccer(2900), official: {...f.official, at: 2900}}).confirmed)
    } else assert.equal(s.used.size, 0)
  }
})

test('stale, replay, cut, excessive delay or gap drops a pending goal', () => {
  const f = soccer(2800)
  for (const [s, frame, delay] of [
    [playThrough(2700), f, MAX_AGE + 1],
    [playThrough(2700), {...f, replay: true}, 0],
    [playThrough(2700), {...f, cut: true}, 0],
    [playThrough(2300), f, 0],
    [playThrough(3600, 'unconfirmed'), {...soccer(3700), official: {...f.official, at: 3700}}, 0]
  ]) {
    assert.ok(s.pending)
    assert.ok(!push(s, frame, delay).confirmed)
    assert.equal(s.pending, null)
    assert.equal(s.score, 0)
  }
})

test('reversal requires a new ID, matching goal reference, fresh decision and restored score', () => {
  const s = playThrough(2800)
  const f = soccer(8800)
  const decision = (t, patch = {}) => ({...soccer(t), official: {...f.official, id: 'gate-' + t, at: t, ...patch}})
  for (const frame of [decision(2900), decision(8400, {id: 'gate-1'}), decision(8500, {ref: 'other'}),
                      decision(8600, {at: 8000}), decision(8700, {score: '10'})]) {
    assert.ok(!push(s, frame).confirmed)
    assert.equal(s.score, 1)
  }
  const e = push(s, f)
  assert.equal(e.kind, 'correction')
  assert.equal(e.ref, goal.id)
  assert.equal(s.score, 0)
  const used = s.used.size
  assert.ok(!push(s, decision(8900, {id: f.official.id})).confirmed)
  assert.equal(s.used.size, used)
})

test('cost estimates separate fixed token allowances and duration, rejecting invalid inputs', () => {
  const usd = estimate()
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b)
  near(usd.backend, .156)
  near(usd.consultant, 1.106)
  near(usd.gameText, .0504)
  near(usd.review, .24)
  near(usd.sports, 1.0104)
  near(estimate(0, 0, 0).consultant, usd.backend)
  near(estimate(0, 0, 0).sports, usd.review + usd.gameText)
  for (const arg of [[-1], [Infinity], [1, '5'], [1, 2, NaN], [1, 2, 241]])
    assert.throws(() => estimate(...arg), /duration/)
})

test('preview links only confirmed facts and cues to dry runs, without media', () => {
  const plan = preview(answers, 'overturned')
  for (const item of [plan.live, plan.replay, plan.proposal, ...plan.speech]) {
    assert.equal(item.dryRun, true)
    assert.equal(Object.isFrozen(item), true)
  }
  assert.deepEqual(JSON.parse(plan.proposal.body.input), consult(demonstration(), answers).facts)
  assert.deepEqual(plan.speech.map(s => s.cue.text), [goal.text, correction.text])
  assert.deepEqual(plan.speech.map(s => s.createdMs), [goal.startMs, correction.startMs])
  assert.doesNotMatch(JSON.stringify(plan), /pixels|4821|base64|Bearer /)
  for (const a of [{}, {manual: 'Automatic'}, {manual: 'Unsure'}]) {
    const paused = preview(a, 'conflict')
    assert.equal(paused.proposal, null)
    assert.deepEqual(paused.speech, [])
  }
})
