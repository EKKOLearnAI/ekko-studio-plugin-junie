import test from 'node:test'
import assert from 'node:assert/strict'
import { Acp } from '../acp.mjs'

for (const supported of [true, false]) test('ACP steering is scoped to a negotiated prompt, supported=' + supported, async t => {
  const script = `
    const send = (id, result) => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
    let prompt
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const { id, method, params } = JSON.parse(line)
      if (method === 'initialize') send(id, { protocolVersion: 1, _meta: { steering: { supported: ${supported} } } })
      if (method === 'session/prompt') {
        prompt = id
        if (!${supported}) send(id, { stopReason: 'end_turn' })
      }
      if (method === '_session/steering' && params.sessionId === 'live' && params.prompt[0].text === 'more') {
        send(id, { outcome: 'injected' })
        send(prompt, { stopReason: 'end_turn' })
      }
    })
  `
  const acp = new Acp(process.execPath, ['-e', script], {}, () => {})
  t.after(() => acp.close())
  const signal = AbortSignal.timeout(5000)
  const hello = await acp.request('initialize', {}, signal)
  const release = t.mock.fn()
  let receipt
  const host = { registerAcpSteering(info, sessionId, request) {
    assert.equal(info, hello)
    receipt = request('_session/steering', { sessionId, prompt: [{ type: 'text', text: 'more' }] })
    return release
  } }
  const result = await acp.request('session/prompt', { sessionId: 'live', prompt: [] }, signal, host)
  assert.equal(result.stopReason, 'end_turn')
  assert.equal((await receipt)?.outcome, supported ? 'injected' : undefined)
  assert.equal(release.mock.callCount(), Number(supported))
})
