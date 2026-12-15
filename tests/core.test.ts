import { describe, expect, it } from 'vitest'

import { DeviceStore, exportEvents } from '../src/core/store'
import { compare, defaultData, EVENT_FORMAT } from '../src/core/types'

function makeStore() {
  let time = 1_000
  return { store: new DeviceStore(() => time), advance: (ms = 1) => (time += ms) }
}

describe('device simulation', () => {
  it('triggers a high event once, clears it, and can trigger again', () => {
    const { store, advance } = makeStore()
    const first = store.applyReading('dev_sentinel', { temperatureC: 32, humidityPct: 55, doorOpen: 0 })
    expect(first).toHaveLength(1)
    expect(first[0].severity).toBe('high')
    expect(first[0].resolution).toBe('triggered')
    advance()
    const repeated = store.applyReading('dev_sentinel', { temperatureC: 33, humidityPct: 55, doorOpen: 0 })
    expect(repeated).toHaveLength(0)
    const cleared = store.applyReading('dev_sentinel', { temperatureC: 25, humidityPct: 55, doorOpen: 0 })
    expect(cleared[0].resolution).toBe('cleared')
    const again = store.applyReading('dev_sentinel', { temperatureC: 34, humidityPct: 55, doorOpen: 0 })
    expect(again).toHaveLength(1)
    expect(again[0].idempotencyKey).not.toBe(first[0].idempotencyKey)
  })

  it('detects water and power loss with unique idempotency keys', () => {
    const { store } = makeStore()
    const leak = store.applyReading('dev_leak', { waterDetected: 1 })
    const power = store.applyReading('dev_power', { powerPresent: 0 })
    expect(leak[0].message).toContain('Water')
    expect(power[0].message).toContain('Power')
    expect(new Set([...leak, ...power].map((event) => event.idempotencyKey)).size).toBe(2)
  })

  it('refuses readings from an offline device', () => {
    const { store } = makeStore()
    store.setOnline('dev_leak', false)
    expect(() => store.applyReading('dev_leak', { waterDetected: 1 })).toThrow('offline')
  })

  it('updates thresholds and re-evaluates on the next reading', () => {
    const { store } = makeStore()
    const rule = store.getState().rules.find((candidate) => candidate.id === 'leak-water')!
    store.updateRule(rule.id, { value: 2, severity: 'warning' })
    expect(store.applyReading('dev_leak', { waterDetected: 1 })).toHaveLength(0)
    const triggered = store.applyReading('dev_leak', { waterDetected: 3 })
    expect(triggered[0].severity).toBe('warning')
  })

  it('exports simulated events with an explicit disclaimer', () => {
    const { store } = makeStore()
    store.applyReading('dev_power', { powerPresent: 0 })
    const parsed = JSON.parse(exportEvents(store.getState()))
    expect(parsed.format).toBe(EVENT_FORMAT)
    expect(parsed.source).toBe('simulation')
    expect(parsed.disclaimer).toContain('No physical device was read')
    expect(parsed.events).toHaveLength(1)
  })

  it('has deterministic comparison semantics', () => {
    expect(compare(2, '>', 1)).toBe(true)
    expect(compare(1, '>=', 1)).toBe(true)
    expect(compare(0, '==', 0)).toBe(true)
    expect(compare(1, '<', 1)).toBe(false)
    expect(defaultData().devices).toHaveLength(3)
  })
})
