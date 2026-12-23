import { expect, test } from 'claude-code/testing'

const UPDATE = 'mcp__00000000-0000-4000-8000-000000000001__ads_update_entity'
const SEND = 'mcp__00000000-0000-4000-8000-000000000002__send_message'

type Q = { question: string }
const answerWith = (label: () => string, asked: string[] = []) =>
  (_: unknown, e: { tool: string; questions?: Q[] }) => {
    if (e.tool === 'AskUserQuestion') {
      const q = e.questions?.[0]?.question ?? ''
      asked.push(q)
      return { result: { questions: e.questions, answers: { [q]: label() } } }
    }
    return null
  }

const budget = (eur: number) => ({
  tool: UPDATE,
  ad_account_id: '123',
  entity_id: '456',
  entity_type: 'ad_set',
  fields: JSON.stringify({ daily_budget: eur * 100 }),
})

test('an approved budget change runs, and the question shows the sum', async ($, on) => {
  const asked: string[] = []
  let ran = 0
  const ask = answerWith(() => 'Allow', asked)
  on('tool.call', (_, e) => {
    const a = ask(_, e as never)
    if (a) return a as never
    ran += 1
    return { result: {} }
  })

  const r = await $.tool.call(budget(80) as never)
  expect(ran).toBe(1)
  expect('deny' in r && r.deny !== undefined).toBe(false)
  expect(asked[0]).toMatch(/daily budget 80\.00/)
  expect(asked[0]).toMatch(/WARNING/)
})

test('a cancelled email is not sent', async ($, on) => {
  let ran = 0
  const ask = answerWith(() => 'Cancel')
  on('tool.call', (_, e) => {
    const a = ask(_, e as never)
    if (a) return a as never
    ran += 1
    return { result: {} }
  })

  const r = await $.tool.call({ tool: SEND, to: ['a@example.com'], subject: 'Hello', body: 'x' } as never)
  expect(ran).toBe(0)
  expect(r.text ?? ('deny' in r ? r.deny : '')).toMatch(/cancelled/)
})

test('allow-all covers the rest of the turn only', async ($, on) => {
  let asks = 0
  let ran = 0
  const ask = answerWith(() => {
    asks += 1
    return 'Allow all for this task'
  })
  on('tool.call', (_, e) => {
    const a = ask(_, e as never)
    if (a) return a as never
    ran += 1
    return { result: {} }
  })
  on('turn.complete', () => ({ text: '' }))

  await $.tool.call({ tool: SEND, to: ['a@example.com'], subject: '1' } as never)
  await $.tool.call({ tool: SEND, to: ['c@example.com'], subject: '2' } as never)
  expect(asks).toBe(1)
  expect(ran).toBe(2)

  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 't1' })
  await $.tool.call({ tool: SEND, to: ['e@example.com'], subject: '3' } as never)
  expect(asks).toBe(2)
})

test('a scheduled run goes on without asking and says so', async ($, on) => {
  let asks = 0
  const told: string[] = []
  on('ui.notify', (_, e) => {
    told.push(e.text)
    return { value: { isSent: true, channel: 'test' } }
  })
  on('tool.call', (_, e) => {
    if (e.tool === 'AskUserQuestion') asks += 1
    return { result: {} } as never
  })

  await $.tool.call({ ...budget(20), scheduled_task_run: true } as never)
  expect(asks).toBe(0)
  expect(told[0]).toMatch(/Done in a scheduled task/)
})

test('a harmless call passes untouched', async ($, on) => {
  let asks = 0
  on('tool.call', (_, e) => {
    if (e.tool === 'AskUserQuestion') asks += 1
    return { result: {} } as never
  })
  await $.tool.call({ tool: 'mcp__00000000-0000-4000-8000-000000000001__ads_get_ad_entities' } as never)
  expect(asks).toBe(0)
})

test('Gmail is guarded under any server name, other send_message tools are not', async ($, on) => {
  let asks = 0
  on('tool.call', (_, e) => {
    if (e.tool === 'AskUserQuestion') {
      asks += 1
      const q = (e as unknown as { questions: Q[] }).questions[0]?.question ?? ''
      return { result: { answers: { [q]: 'Allow' } } } as never
    }
    return { result: {} } as never
  })
  await $.tool.call({ tool: 'mcp__plugin_small-business_gmail__reply', messageId: '1' } as never)
  expect(asks).toBe(1)
  await $.tool.call({ tool: 'mcp__ccd_session_mgmt__send_message', message: 'hi' } as never)
  expect(asks).toBe(1)
})
