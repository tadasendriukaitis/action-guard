import type { EngineInterface, Register } from 'claude-code'

// Meta Ads connector actions that spend money, go live or delete something.
const META_ACTIONS: Record<string, string> = {
  ads_activate_entity: 'Activate',
  ads_update_entity: 'Change',
  ads_boost_ig_post: 'Boost Instagram post',
  ads_duplicate_entity: 'Duplicate',
  ads_create_campaign: 'Create campaign',
  ads_create_ad_set: 'Create ad set',
  ads_create_ad: 'Create ad',
  ads_delete_custom_audience: 'Delete audience',
  ads_creative_delete: 'Delete creative',
  ads_catalog_delete_product: 'Delete catalog product',
  ads_catalog_product_set_delete: 'Delete product set',
  ads_catalog_product_feed_delete: 'Delete product feed',
}

// claude.ai connectors are named by an id, plugin and local servers by name.
// The id differs, so any id-named server with these exact tool names is guarded.
const GMAIL_TOOL = /^mcp__(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[\w-]*gmail[\w-]*)__(send_message|reply|forward)$/i
const GMAIL_ACTIONS: Record<string, string> = {
  send_message: 'Send email',
  reply: 'Reply to email',
  forward: 'Forward email',
}

// Higgsfield can change Meta ads too.
const HIGGSFIELD_META_WRITE = /__meta_ads_write$/

// Daily budgets above this get a warning. In the ad account's own currency.
const BIG_DAILY_BUDGET = 50

type Input = Record<string, unknown>

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const list = (v: unknown): string | null =>
  Array.isArray(v) && v.length > 0 ? v.filter(x => typeof x === 'string').join(', ') : null
const money = (cents: unknown): number | null => {
  const n = typeof cents === 'string' ? Number(cents) : cents
  return typeof n === 'number' && Number.isFinite(n) ? n / 100 : null
}

const parseFields = (v: unknown): Input => {
  if (typeof v !== 'string') return {}
  try {
    const parsed: unknown = JSON.parse(v)
    return parsed !== null && typeof parsed === 'object' ? (parsed as Input) : {}
  } catch {
    return {}
  }
}

type Check = { summary: string; warning: string | null }

const metaCheck = (action: string, label: string, input: Input): Check => {
  const what = [str(input.entity_type), str(input.entity_id)].filter(Boolean).join(' ')
  const parts = [what ? `${label} ${what}` : label]
  let daily: number | null = null

  if (action === 'ads_update_entity') {
    const f = parseFields(input.fields)
    daily = money(f.daily_budget)
    const lifetime = money(f.lifetime_budget)
    if (daily !== null) parts.push(`daily budget ${daily.toFixed(2)}`)
    if (lifetime !== null) parts.push(`lifetime budget ${lifetime.toFixed(2)}`)
    if (str(f.status)) parts.push(`status ${String(f.status)}`)
    if (input.discard_draft_changes === true) parts.push('discard draft changes')
    const other = Object.keys(f).filter(k => !['daily_budget', 'lifetime_budget', 'status'].includes(k))
    if (other.length > 0) parts.push(`other fields: ${other.slice(0, 5).join(', ')}`)
  } else if (action === 'ads_boost_ig_post') {
    daily = money(input.daily_budget)
    if (daily !== null) parts.push(`${daily.toFixed(2)} a day`)
    if (typeof input.duration_days === 'number') parts.push(`${input.duration_days} days`)
  } else {
    const name = str(input.name) ?? str(parseFields(input.fields).name)
    if (name) parts.push(`"${name}"`)
    if (input.publish_as_active === true) parts.push('live at once')
  }
  const account = str(input.ad_account_id)
  if (account) parts.push(`account ${account}`)

  const warning =
    daily !== null && daily > BIG_DAILY_BUDGET
      ? `WARNING: daily budget above ${BIG_DAILY_BUDGET}.`
      : null
  return { summary: parts.join(', '), warning }
}

const gmailCheck = (label: string, input: Input): Check => {
  const parts = [label]
  const to = list(input.to)
  if (to) parts.push(`to: ${to}`)
  const cc = list(input.cc)
  if (cc) parts.push(`cc: ${cc}`)
  const subject = str(input.subject)
  if (subject) parts.push(`subject: "${subject}"`)
  const draft = str(input.draftId)
  if (draft) parts.push(`draft ${draft}`)
  if (!to && !draft && str(input.messageId)) parts.push(`message ${String(input.messageId)}`)
  return { summary: parts.join(', '), warning: null }
}

const checkOf = (tool: string, input: Input): Check | null => {
  const meta = /__(ads_[a-z_]+)$/.exec(tool)
  if (meta?.[1] && META_ACTIONS[meta[1]]) return metaCheck(meta[1], META_ACTIONS[meta[1]] ?? '', input)
  const gmail = GMAIL_TOOL.exec(tool)
  const label = gmail?.[1] ? GMAIL_ACTIONS[gmail[1].toLowerCase()] : undefined
  if (label) return gmailCheck(label, input)
  if (HIGGSFIELD_META_WRITE.test(tool)) return { summary: 'Meta ads change through Higgsfield', warning: null }
  return null
}

async function tell($: EngineInterface, text: string): Promise<void> {
  try {
    await $.ui.notify(text, { title: 'Action guard' })
  } catch {
    $.ui.toast(text, { timeoutMs: 8000 })
  }
}

const ALLOW = 'Allow'
const ALLOW_ALL = 'Allow all for this task'
const CANCEL = 'Cancel'

export const register: Register = on => {
  // Where the running turn came from, and whether you allowed every guarded
  // action until it ends (sending a batch makes one call per email).
  let isScheduledTurn = false
  let isAllowedForTurn = false

  on('prompt.submit', async ($, e, next) => {
    if (e.turnId === undefined) {
      isScheduledTurn = e.origin?.kind === 'scheduled-trigger'
      isAllowedForTurn = false
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) isAllowedForTurn = false
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const input = e as unknown as Input
    const check = checkOf(e.tool, input)
    if (check === null) return next(e)

    // A scheduled task you set up runs on, and you are told what it did.
    if (isScheduledTurn || input.scheduled_task_run === true) {
      const result = await next(e)
      const isOk = !('deny' in result && result.deny !== undefined) && result.isError !== true
      await tell($, `${isOk ? 'Done' : 'Failed'} in a scheduled task: ${check.summary}`)
      return result
    }

    if (isAllowedForTurn) return next(e)

    const question = `${check.warning ? `${check.warning} ` : ''}${check.summary}. Allow?`
    let answer: string
    try {
      answer = await $.ui.ask(question, { header: 'Guard', options: [ALLOW, ALLOW_ALL, CANCEL] })
    } catch {
      return { deny: `Action guard: not approved (${check.summary}). Nothing was done.` }
    }

    if (answer === ALLOW) return next(e)
    if (answer === ALLOW_ALL) {
      isAllowedForTurn = true
      return next(e)
    }
    const why = answer === CANCEL ? '' : ` User's comment: ${answer}`
    return { deny: `Action guard: the user cancelled (${check.summary}).${why}` }
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'Action guard failed, so the action was stopped. Ask the user to check it.' },
  )
}
