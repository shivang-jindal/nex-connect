import { describe, expect, it } from 'vitest'

import { DeviceStore, exportEvents, exportEventsCsv } from '../src/core/store'
import { compare, defaultData, EVENT_FORMAT, type DeviceEvent } from '../src/core/types'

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

describe('honest alert state', () => {
  it('a reading that omits a field does not clear its alert or retrigger it', () => {
    const { store } = makeStore()
    const first = store.applyReading('dev_sentinel', { temperatureC: 32, humidityPct: 55, doorOpen: 0 })
    expect(first).toHaveLength(1)
    const partial = store.applyReading('dev_sentinel', { humidityPct: 55 })
    expect(partial).toHaveLength(0)
    const device = () => store.getState().devices.find((d) => d.id === 'dev_sentinel')!
    expect(device().activeAlerts).toContain('sentinel-temp')
    const again = store.applyReading('dev_sentinel', { temperatureC: 33 })
    expect(again).toHaveLength(0)
    const cleared = store.applyReading('dev_sentinel', { temperatureC: 20 })
    expect(cleared).toHaveLength(1)
    expect(cleared[0].resolution).toBe('cleared')
    expect(device().activeAlerts).not.toContain('sentinel-temp')
  })

  it('one clock read per event: the id names the same instant as at', () => {
    const { store } = makeStore()
    const [event] = store.applyReading('dev_power', { powerPresent: 0 })
    expect(event.id.startsWith(`evt_${event.at}_`)).toBe(true)
  })
})

describe('CSV export', () => {
  it('exports the simulated events as RFC 4180 CSV', () => {
    const { store } = makeStore()
    store.applyReading('dev_power', { powerPresent: 0 })
    const csv = exportEventsCsv(store.getState())
    expect(csv.endsWith('\r\n')).toBe(true)
    const lines = csv.trimEnd().split('\r\n')
    expect(lines[0]).toBe('id,at,deviceId,deviceKind,severity,field,value,threshold,operator,resolution,message,idempotencyKey,source')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('dev_power')
    expect(lines[1]).toContain('Power presence lost')
  })

  it('quotes cells containing commas or quotes and handles an empty log', () => {
    const base = defaultData(() => 1)
    const event: DeviceEvent = {
      id: 'evt_1_1', deviceId: 'dev_x', deviceKind: 'sentinel', at: 1, severity: 'high',
      field: 'temperatureC', value: 31, threshold: 30, operator: '>', message: 'hot, "very" hot',
      resolution: 'triggered', idempotencyKey: 'dev_x:r:triggered:1', source: 'simulation',
    }
    const csv = exportEventsCsv({ ...base, events: [event] })
    expect(csv).toContain('"hot, ""very"" hot"')
    expect(exportEventsCsv({ ...base, events: [] }).trimEnd().split('\r\n')).toHaveLength(1)
  })
})
