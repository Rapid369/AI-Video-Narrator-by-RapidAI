// GPT-Live client lifecycle. No capture, network discovery or credentials here.
// https://developers.openai.com/api/docs/guides/voice-webrtc?api=live
// The caller supplies a fresh peer, owned tracks and an authorized exchange.
// Sharing a track requires a new explicit decision. Stopping prevents future
// samples. It cannot retract media already received by another participant.
export function createPeer({peer, exchange, onEvent = () => {}, timeoutMs = 10000}) {
  if (!peer || typeof exchange !== 'function' || typeof onEvent !== 'function' ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000)
    throw new TypeError('Invalid peer configuration')

  let state = 'idle', mic, video, channel, current, timer
  let remoteReady = false, started, applyingAnswer = false
  let resolveStart, rejectStart, resolveClose
  const closed = new Promise(resolve => { resolveClose = resolve })
  const life = new AbortController()
  const active = () => state === 'ready' || state === 'sharing'
  const listen = (target, type, handler) =>
    target.addEventListener(type, handler, {signal: life.signal})
  const safely = fn => { try { fn() } catch { /* Continue releasing other tracks. */ } }
  const stop = track => safely(() => {
    if (track && track.readyState !== 'ended') track.stop()
  })
  const releaseVideo = () => {
    const old = current
    current = undefined
    if (old) {
      old.track.removeEventListener('ended', old.ended)
      stop(old.track)
    }
  }
  function releaseInputs() {
    releaseVideo()
    stop(mic)
    mic = undefined
  }
  function finish(confirmed = false, reason = 'Session stopped') {
    if (state === 'closed') return
    state = 'closed'
    clearTimeout(timer)
    life.abort()
    releaseInputs()
    safely(() => channel?.close())
    safely(() => peer.close())
    rejectStart?.(new Error(reason))
    resolveClose({confirmed})
  }
  const fail = () => finish(false, 'Connection unavailable')
  function notify(event) {
    try { Promise.resolve(onEvent(event)).catch(fail) } catch { fail() }
  }
  function ready() {
    if (!remoteReady || !started || state !== 'connecting') return
    if (channel.readyState !== 'open' || mic.readyState !== 'live') return fail()
    clearTimeout(timer)
    state = 'ready'
    resolveStart()
    notify(started)
  }
  function receive({data}) {
    if (typeof data !== 'string' || data.length > 262144) return fail()
    let event
    try { event = JSON.parse(data) } catch { return fail() }
    if (!event || typeof event.type !== 'string' || event.type === 'error') return fail()
    if (event.type === 'session.closed') {
      finish(true)
      notify(event)
    } else if (event.type === 'session.started') {
      if (!applyingAnswer || state !== 'connecting' || started) return fail()
      started = event
      ready()
    } else if (active()) notify(event)
  }

  async function negotiate() {
    const offer = await peer.createOffer()
    if (life.signal.aborted) return
    await peer.setLocalDescription(offer)
    if (life.signal.aborted) return
    if (peer.iceGatheringState !== 'complete') {
      await new Promise(resolve => {
        listen(peer, 'icegatheringstatechange', () => {
          if (peer.iceGatheringState === 'complete') resolve()
        })
        life.signal.addEventListener('abort', () => resolve(), {once:true})
      })
    }
    if (life.signal.aborted) return
    const sdp = peer.localDescription?.sdp
    if (typeof sdp !== 'string' || !/^m=audio [1-9]/m.test(sdp) ||
        !/^m=video [1-9]/m.test(sdp) || !/^m=application [1-9]/m.test(sdp) ||
        !/^a=rtpmap:\d+ H264\/90000\s*$/im.test(sdp))
      throw new Error('Missing media or H.264')
    const answer = await exchange(sdp, life.signal)
    if (life.signal.aborted) return
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('Missing answer')
    applyingAnswer = true
    await peer.setRemoteDescription({type:'answer',sdp:answer})
    remoteReady = true
    ready()
  }
  async function start(track, consent) {
    if (consent !== true || track?.kind !== 'audio' || track.readyState !== 'live' ||
        state !== 'idle') {
      if (track !== mic && track !== current?.track) stop(track)
      if (consent !== true && mic) close()
      throw new Error('Live audio and explicit consent required on a fresh peer')
    }
    state = 'connecting'
    mic = track
    const startup = new Promise((resolve,reject) => {
      resolveStart = resolve
      rejectStart = reject
    })
    timer = setTimeout(() => finish(false, 'Startup timed out'), timeoutMs)
    try {
      listen(peer, 'connectionstatechange', () => {
        if (['disconnected','failed','closed'].includes(peer.connectionState)) fail()
      })
      listen(peer, 'iceconnectionstatechange', () => {
        if (['disconnected','failed','closed'].includes(peer.iceConnectionState)) fail()
      })
      listen(mic, 'ended', close)
      peer.addTrack(mic)
      video = peer.addTransceiver('video', {direction:'sendonly'})
      channel = peer.createDataChannel('oai-events')
      listen(channel, 'message', receive)
      listen(channel, 'close', fail)
      listen(channel, 'error', fail)
      negotiate().catch(fail)
    } catch { fail() }
    return startup
  }

  // Serialize sender operations. Stopping invalidates ownership immediately,
  // even if replaceTrack() has not returned. Old requests cannot detach new ones.
  let queue = Promise.resolve()
  function enqueue(operation) {
    const job = queue.then(operation)
    queue = job.catch(() => {})
    return job
  }
  // A stuck sender cannot hold the queue or a second camera open forever.
  async function replace(track) {
    const deadline = setTimeout(fail,timeoutMs)
    let aborted
    const cancelled = new Promise((_,reject) => {
      aborted = () => reject(new Error('Sender cancelled'))
      life.signal.addEventListener('abort',aborted,{once:true})
    })
    try {
      if (track && track.readyState !== 'live') throw new Error('Track stopped')
      await Promise.race([cancelled,video.sender.replaceTrack(track)])
    } finally {
      clearTimeout(deadline)
      life.signal.removeEventListener('abort',aborted)
    }
  }
  async function stopSharing() {
    if (!active() || !current) return false
    releaseVideo()
    state = 'ready'
    return enqueue(async () => {
      if (!active()) return false
      try { await replace(null) }
      catch { fail(); return false }
      return true
    })
  }
  async function share(track, consent) {
    if (consent !== true || track?.kind !== 'video' || track.readyState !== 'live' ||
        !active() || video.currentDirection !== 'sendonly') {
      if (track !== mic && track !== current?.track) stop(track)
      if (consent !== true) void stopSharing()
      throw new Error('A started session, negotiated video and explicit consent are required')
    }
    if (current?.track === track) return current.job
    releaseVideo()
    state = 'ready'
    const token = {track, ended:() => { if (current === token) void stopSharing() }}
    current = token
    track.addEventListener('ended', token.ended)
    token.job = enqueue(async () => {
      if (current !== token || !active()) return false
      try {
        await replace(track)
      } catch {
        if (current === token) releaseVideo()
        return false
      }
      if (current !== token || !active()) return false
      if (track.readyState !== 'live') { void stopSharing(); return false }
      state = 'sharing'
      return true
    })
    return token.job
  }
  function send(event) {
    const id = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value)
    if (!active() || channel.readyState !== 'open' ||
        !['session.commentary.append','session.thinking.append'].includes(event?.type) ||
        !id(event.event_id) || !id(event.delegation_id) ||
        typeof event.content !== 'string' || event.content.length > 500) return false
    const {type,event_id,delegation_id,content} = event
    try {
      channel.send(JSON.stringify({type,event_id,delegation_id,content}))
      return true
    } catch { fail(); return false }
  }
  function close() {
    if (state === 'closed' || state === 'closing') return closed
    if (!active() || channel.readyState !== 'open') {
      finish()
      return closed
    }
    // End capture immediately. Keep the control channel for final usage only.
    state = 'closing'
    releaseInputs()
    timer = setTimeout(() => finish(false),timeoutMs)
    try { channel.send(JSON.stringify({type:'session.close'})) } catch { fail() }
    return closed
  }
  return Object.freeze({start, share, stopSharing, send, close, get state(){return state}})
}
