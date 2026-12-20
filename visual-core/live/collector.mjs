// One collector per out-of-band response on a dedicated, ordered WebSocket.
// https://developers.openai.com/api/reference/resources/realtime/server-events
// This module neither sends nor plays audio. The producer must audition it.
// A matching transcript cannot establish that the audio itself is accurate.
import { Buffer } from 'node:buffer'
import { isDeepStrictEqual } from 'node:util'
import { checkSpeech, speechPlan } from '../providers.mjs'

const MAX_EVENTS = 2048
const MAX_PCM = 24000 * 2 * 8 // Eight seconds of 24 kHz mono PCM16 per short cue.
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(value)
const pcm24 = format => format?.type === 'audio/pcm' && format.rate === 24000
const voiceOnly = modalities => modalities === undefined ||
  (Array.isArray(modalities) && modalities.length === 1 && modalities[0] === 'audio')

export class SpeechCollector {
  #plan
  #now
  #session
  #ready = false
  #response
  #item
  #events = new Set()
  #optional = new Set()
  #chunks = []
  #size = 0
  #audioDone = false
  #transcript
  #partial = ''
  #closed = false

  constructor(plan) {
    const canonical = speechPlan(plan?.cue, plan?.createdMs)
    if (!canonical || !isDeepStrictEqual(plan, canonical)) throw new TypeError('Invalid speech plan')
    this.#plan = canonical
    this.#now = canonical.createdMs
  }

  #clear() {
    this.#closed = true
    for (const bytes of this.#chunks) bytes.fill(0)
    this.#chunks.length = 0
    this.#size = 0
    this.#events.clear()
    this.#optional.clear()
    this.#partial = ''
    this.#transcript = null
  }

  #discard(reason) {
    this.#clear()
    return { status: 'discard', reason }
  }

  // Use on socket closure, timeout, superseding correction or operator cancel.
  cancel() { return this.#discard('cancelled') }

  push(event, nowMs) {
    if (this.#closed) return { status: 'discard', reason: 'closed' }
    const cue = this.#plan.cue
    if (!Number.isSafeInteger(nowMs) || nowMs < this.#now || nowMs >= cue.expiresMs)
      return this.#discard('clock')
    this.#now = nowMs
    if (!id(event?.event_id) || this.#events.has(event.event_id) || this.#events.size >= MAX_EVENTS)
      return this.#discard('event')
    this.#events.add(event.event_id)
    const { type, session, response } = event
    if (type === 'error') return this.#discard('provider')
    if (type === 'rate_limits.updated') return null
    if (!this.#session) {
      if (type !== 'session.created' || !id(session?.id)) return this.#discard('session')
      this.#session = session.id
      return null
    }
    if (!this.#ready) {
      if (type !== 'session.updated' || session?.id !== this.#session ||
          !pcm24(session.audio?.output?.format) || !voiceOnly(session.output_modalities) ||
          (session.tools !== undefined && (!Array.isArray(session.tools) || session.tools.length)) ||
          session.audio.input?.turn_detection != null) return this.#discard('configuration')
      this.#ready = true
      return null
    }

    if (type === 'response.created' || type === 'response.done') {
      if (response?.metadata?.cue_id !== cue.id || !id(response.id) ||
          !voiceOnly(response.output_modalities) ||
          (response.audio !== undefined && !pcm24(response.audio?.output?.format)))
        return this.#discard('response')
      if (type === 'response.created') {
        if (this.#response || response.status !== 'in_progress') return this.#discard('lifecycle')
        this.#response = response.id
        return null
      }
      if (response.id !== this.#response || !this.#audioDone ||
          checkSpeech(this.#plan, this.#transcript, event, nowMs) !== 'producer_review')
        return this.#discard('completion')
      const pcm = Buffer.concat(this.#chunks, this.#size)
      this.#clear()
      return { status: 'producer_review', pcm }
    }

    // Optional envelope events may appear between the audio events. Bind them
    // to the same single assistant message and single output_audio part.
    const itemEvent = type === 'response.output_item.added' || type === 'response.output_item.done'
    const partEvent = type === 'response.content_part.added' || type === 'response.content_part.done'
    const itemId = itemEvent ? event.item?.id : event.item_id
    if (!this.#response || event.response_id !== this.#response || event.output_index !== 0 ||
        !id(itemId) || (this.#item && itemId !== this.#item) || (!itemEvent && event.content_index !== 0))
      return this.#discard('correlation')
    this.#item = itemId
    if (itemEvent || partEvent) {
      if (this.#optional.has(type)) return this.#discard('duplicate')
      this.#optional.add(type)
      if (itemEvent && (event.item.type !== 'message' || event.item.role !== 'assistant'))
        return this.#discard('item')
      if (partEvent && !['audio', 'output_audio'].includes(event.part?.type)) return this.#discard('part')
      if (type === 'response.content_part.done' && event.part.transcript !== undefined &&
          event.part.transcript !== cue.text)
        return this.#discard('part')
      if (type === 'response.output_item.done' &&
          (event.item.status !== 'completed' || !Array.isArray(event.item.content) ||
            event.item.content.length !== 1 || event.item.content[0]?.type !== 'output_audio' ||
            event.item.content[0].transcript !== cue.text)) return this.#discard('item')
      return null
    }

    switch (type) {
      case 'response.output_audio.delta': {
        const encoded = event.delta
        if (this.#audioDone || typeof encoded !== 'string' || !encoded.length ||
            encoded.length > 4 * Math.ceil((MAX_PCM - this.#size) / 3) || encoded.length % 4)
          return this.#discard('audio')
        const bytes = Buffer.from(encoded, 'base64')
        if (!bytes.length || bytes.length % 2 || this.#size + bytes.length > MAX_PCM ||
            bytes.toString('base64') !== encoded) return this.#discard('pcm')
        this.#chunks.push(bytes)
        this.#size += bytes.length
        return null
      }
      case 'response.output_audio.done':
        if (!this.#size || this.#audioDone) return this.#discard('audio')
        this.#audioDone = true
        return null
      case 'response.output_audio_transcript.delta':
        if (this.#transcript || typeof event.delta !== 'string' ||
            event.delta.length > cue.text.length || !cue.text.startsWith(this.#partial + event.delta))
          return this.#discard('transcript')
        this.#partial += event.delta
        return null
      case 'response.output_audio_transcript.done':
        if (this.#transcript || event.transcript !== cue.text ||
            (this.#partial && this.#partial !== event.transcript)) return this.#discard('transcript')
        // Retain only the fields needed for final verification.
        this.#transcript = { type, response_id: this.#response, item_id: this.#item,
          output_index: 0, content_index: 0, transcript: event.transcript }
        return null
      default:
        return this.#discard('unexpected')
    }
  }
}
