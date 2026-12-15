/** Local-first device store. Every reading is synthetic and labelled as such. */

import { clone, compare, defaultData, EVENT_FORMAT, SCHEMA_VERSION, type DeviceData, type DeviceEvent, type Rule } from './types'

const STORAGE_KEY = 'nex.connect.workbench.v1'

export class DeviceStore {
  private data: DeviceData
  private readonly listeners = new Set<() => void>()
  private readonly clock: () => number

  constructor(clock: () => number = Date.now) {
    this.clock = clock
    this.data = defaultData(clock)
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw) as DeviceData
          if (parsed.schemaVersion === SCHEMA_VERSION && Array.isArray(parsed.devices)) {
            this.data = parsed
          }
        }
      }
    } catch {
      // Corrupt or unavailable storage must never prevent a fresh simulation.
    }
  }

  getState = (): DeviceData => this.data

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private commit(mutate: (draft: DeviceData) => void): void {
    const next = clone(this.data)
    mutate(next)
    this.data = next
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // In-memory state still works if storage is unavailable.
    }
    for (const listener of this.listeners) listener()
  }

  applyReading(deviceId: string, values: Record<string, number>): DeviceEvent[] {
    const produced: DeviceEvent[] = []
    this.commit((draft) => {
      const device = draft.devices.find((candidate) => candidate.id === deviceId)
      if (!device) throw new Error(`Device ${deviceId} not found`)
      if (!device.online) throw new Error(`${device.label} is offline — no reading accepted`)
      device.values = { ...values }
      device.lastSeen = this.clock()
      const previous = new Set(device.activeAlerts)
      const stillActive = new Set<string>()

      for (const rule of draft.rules.filter((candidate) => candidate.deviceKind === device.kind)) {
        const value = values[rule.field]
        if (value === undefined) continue
        const active = compare(value, rule.operator, rule.value)
        if (active) stillActive.add(rule.id)
        if (active && !previous.has(rule.id)) {
          produced.push(createEvent(device, rule, value, this.clock, 'triggered', draft.events.length + produced.length + 1))
        }
        if (!active && previous.has(rule.id)) {
          produced.push(createEvent(device, rule, value, this.clock, 'cleared', draft.events.length + produced.length + 1))
        }
      }
      device.activeAlerts = [...stillActive]
      draft.events.push(...produced)
    })
    return produced
  }

  setOnline(deviceId: string, online: boolean): void {
    this.commit((draft) => {
      const device = draft.devices.find((candidate) => candidate.id === deviceId)
      if (!device) throw new Error(`Device ${deviceId} not found`)
      device.online = online
      device.lastSeen = this.clock()
    })
  }

  updateRule(ruleId: string, patch: Partial<Pick<Rule, 'value' | 'severity'>>): void {
    this.commit((draft) => {
      const rule = draft.rules.find((candidate) => candidate.id === ruleId)
      if (!rule) throw new Error(`Rule ${ruleId} not found`)
      Object.assign(rule, patch)
    })
  }

  clearEvents(): void {
    this.commit((draft) => {
      draft.events = []
      for (const device of draft.devices) device.activeAlerts = []
    })
  }

  reset(): void {
    this.data = defaultData(this.clock)
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
    for (const listener of this.listeners) listener()
  }
}

function createEvent(
  device: DeviceData['devices'][number],
  rule: Rule,
  value: number,
  clock: () => number,
  resolution: 'triggered' | 'cleared',
  sequence: number,
): DeviceEvent {
  return {
    id: `evt_${clock()}_${sequence}`,
    deviceId: device.id,
    deviceKind: device.kind,
    at: clock(),
    severity: resolution === 'cleared' ? 'info' : rule.severity,
    field: rule.field,
    value,
    threshold: rule.value,
    operator: rule.operator,
    message: resolution === 'cleared' ? `${rule.message} — condition cleared` : rule.message,
    resolution,
    idempotencyKey: `${device.id}:${rule.id}:${resolution}:${sequence}`,
    source: 'simulation',
  }
}

export function exportEvents(data: DeviceData, clock: () => number = Date.now): string {
  return JSON.stringify(
    {
      format: EVENT_FORMAT,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: clock(),
      source: 'simulation',
      disclaimer: 'Synthetic events from a simulation workbench. No physical device was read and no alert was delivered.',
      events: data.events,
    },
    null,
    2,
  )
}
