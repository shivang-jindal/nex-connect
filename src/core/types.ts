/** Nex Connect device workbench domain. Simulation only — never real sensor data. */

export const EVENT_FORMAT = 'nex-device-events.v1'
export const SCHEMA_VERSION = 1

export type DeviceKind = 'sentinel' | 'leak' | 'power'
export type Severity = 'info' | 'warning' | 'high'
export type Operator = '>' | '<' | '>=' | '<=' | '=='

export interface Rule {
  id: string
  deviceKind: DeviceKind
  field: string
  operator: Operator
  value: number
  severity: Severity
  message: string
}

export interface Device {
  id: string
  kind: DeviceKind
  label: string
  values: Record<string, number>
  online: boolean
  activeAlerts: string[]
  lastSeen: number
}

export interface DeviceEvent {
  id: string
  deviceId: string
  deviceKind: DeviceKind
  at: number
  severity: Severity
  field: string
  value: number
  threshold: number
  operator: Operator
  message: string
  resolution: 'triggered' | 'cleared'
  idempotencyKey: string
  source: 'simulation'
}

export interface DeviceData {
  schemaVersion: number
  devices: Device[]
  rules: Rule[]
  events: DeviceEvent[]
}

export interface EventExport {
  format: typeof EVENT_FORMAT
  schemaVersion: number
  exportedAt: number
  source: 'simulation'
  disclaimer: string
  events: DeviceEvent[]
}

export function clone<T>(value: T): T {
  return structuredClone(value)
}

export function compare(value: number, operator: Operator, threshold: number): boolean {
  switch (operator) {
    case '>': return value > threshold
    case '<': return value < threshold
    case '>=': return value >= threshold
    case '<=': return value <= threshold
    case '==': return value === threshold
  }
}

export function defaultData(clock: () => number = Date.now): DeviceData {
  const at = clock()
  return {
    schemaVersion: SCHEMA_VERSION,
    devices: [
      {
        id: 'dev_sentinel', kind: 'sentinel', label: 'NexStore Sentinel',
        values: { temperatureC: 26, humidityPct: 55, doorOpen: 0 },
        online: true, activeAlerts: [], lastSeen: at,
      },
      {
        id: 'dev_leak', kind: 'leak', label: 'NexLeak Guard',
        values: { waterDetected: 0 },
        online: true, activeAlerts: [], lastSeen: at,
      },
      {
        id: 'dev_power', kind: 'power', label: 'NexPower Watch',
        values: { powerPresent: 1 },
        online: true, activeAlerts: [], lastSeen: at,
      },
    ],
    rules: [
      { id: 'sentinel-temp', deviceKind: 'sentinel', field: 'temperatureC', operator: '>', value: 30, severity: 'high', message: 'Temperature above safe range' },
      { id: 'sentinel-humidity', deviceKind: 'sentinel', field: 'humidityPct', operator: '>', value: 65, severity: 'warning', message: 'Humidity above safe range' },
      { id: 'sentinel-door', deviceKind: 'sentinel', field: 'doorOpen', operator: '==', value: 1, severity: 'warning', message: 'Door contact opened' },
      { id: 'leak-water', deviceKind: 'leak', field: 'waterDetected', operator: '>=', value: 1, severity: 'high', message: 'Water presence detected' },
      { id: 'power-absent', deviceKind: 'power', field: 'powerPresent', operator: '==', value: 0, severity: 'high', message: 'Power presence lost' },
    ],
    events: [],
  }
}
