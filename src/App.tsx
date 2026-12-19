import { useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent } from 'react'

import { DeviceStore, exportEvents, exportEventsCsv } from './core/store'
import type { Severity } from './core/types'

const store = new DeviceStore()

type Tab = 'devices' | 'policy' | 'events' | 'export'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'devices', label: 'Devices' },
  { id: 'policy', label: 'Policy' },
  { id: 'events', label: 'Events' },
  { id: 'export', label: 'Export' },
]

interface FieldMeta {
  label: string
  unit?: string
  options?: Array<{ value: string; label: string }>
}

const FIELD_META: Record<string, FieldMeta> = {
  temperatureC: { label: 'Temperature', unit: '°C' },
  humidityPct: { label: 'Humidity', unit: '%' },
  doorOpen: {
    label: 'Door contact',
    options: [
      { value: '0', label: 'Closed' },
      { value: '1', label: 'Open' },
    ],
  },
  waterDetected: {
    label: 'Water presence',
    options: [
      { value: '0', label: 'Dry' },
      { value: '1', label: 'Detected' },
    ],
  },
  powerPresent: {
    label: 'Power presence',
    options: [
      { value: '0', label: 'Absent' },
      { value: '1', label: 'Present' },
    ],
  },
}

function fieldLabel(field: string): string {
  return FIELD_META[field]?.label ?? field
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function formatWhen(at: number): string {
  const value = new Date(at)
  return `${value.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${value.toLocaleTimeString(
    undefined,
    { hour: '2-digit', minute: '2-digit', second: '2-digit' },
  )}`
}

export function App() {
  const data = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const [tab, setTab] = useState<Tab>('devices')
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({})
  const [errors, setErrors] = useState<Record<string, Record<string, string>>>({})
  const [ruleDrafts, setRuleDrafts] = useState<Record<string, string>>({})
  const [ruleErrors, setRuleErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([])

  const active = data.devices.filter((device) => device.activeAlerts.length > 0).length
  const online = data.devices.filter((device) => device.online).length

  const valuesFor = (deviceId: string, values: Record<string, number>) => {
    if (drafts[deviceId]) return drafts[deviceId]
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]))
  }

  const updateDraft = (deviceId: string, field: string, value: string, values: Record<string, string>) => {
    setDrafts((current) => ({ ...current, [deviceId]: { ...values, [field]: value } }))
    setErrors((current) => {
      const deviceErrors = current[deviceId]
      if (!deviceErrors?.[field]) return current
      const next = { ...deviceErrors }
      delete next[field]
      return { ...current, [deviceId]: next }
    })
  }

  const apply = (deviceId: string, values: Record<string, string>) => {
    const fieldErrors: Record<string, string> = {}
    const parsed: Record<string, number> = {}
    for (const [key, raw] of Object.entries(values)) {
      const trimmed = raw.trim()
      if (trimmed === '') {
        fieldErrors[key] = 'Enter a value'
        continue
      }
      const numeric = Number(trimmed)
      if (!Number.isFinite(numeric)) {
        fieldErrors[key] = 'Enter a number'
        continue
      }
      parsed[key] = numeric
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors((current) => ({ ...current, [deviceId]: fieldErrors }))
      setNotice({ kind: 'error', text: 'Fix the highlighted readings before applying.' })
      return
    }
    setErrors((current) => ({ ...current, [deviceId]: {} }))
    try {
      const produced = store.applyReading(deviceId, parsed)
      setNotice({
        kind: 'info',
        text: produced.length === 0 ? 'Reading accepted — no threshold crossed' : `${produced.length} event(s) recorded`,
      })
    } catch (error) {
      setNotice({ kind: 'error', text: message(error) })
    }
  }

  const updateRuleValue = (ruleId: string, raw: string) => {
    setRuleDrafts((current) => ({ ...current, [ruleId]: raw }))
    const trimmed = raw.trim()
    if (trimmed === '') {
      setRuleErrors((current) => ({ ...current, [ruleId]: 'Enter a threshold' }))
      return
    }
    if (!Number.isFinite(Number(trimmed))) {
      setRuleErrors((current) => ({ ...current, [ruleId]: 'Threshold must be a number' }))
      return
    }
    setRuleErrors((current) => ({ ...current, [ruleId]: '' }))
    store.updateRule(ruleId, { value: Number(trimmed) })
  }

  const toggleOnline = (deviceId: string, label: string, wasOnline: boolean) => {
    try {
      store.setOnline(deviceId, !wasOnline)
      setNotice({ kind: 'info', text: `${label} marked ${wasOnline ? 'offline' : 'online'}` })
    } catch (error) {
      setNotice({ kind: 'error', text: message(error) })
    }
  }

  const clearEvents = () => {
    store.clearEvents()
    setNotice({ kind: 'info', text: 'Event timeline cleared' })
  }

  const downloadExport = () => {
    const url = URL.createObjectURL(new Blob([exportEvents(data)], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'nex-device-events-simulation.json'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice({ kind: 'info', text: 'Simulated event export downloaded' })
  }

  const downloadCsv = () => {
    const url = URL.createObjectURL(new Blob([exportEventsCsv(data)], { type: 'text/csv' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'nex-device-events-simulation.csv'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice({ kind: 'info', text: 'Simulated event CSV downloaded' })
  }

  const resetSimulation = () => {
    store.reset()
    setDrafts({})
    setErrors({})
    setRuleDrafts({})
    setRuleErrors({})
    setNotice({ kind: 'info', text: 'Simulation reset to defaults' })
  }

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = TABS.length - 1
    if (next === null) return
    event.preventDefault()
    setTab(TABS[next].id)
    tabButtons.current[next]?.focus()
  }

  return (
    <div className="shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">N</div>
          <div>
            <h1>Nex Connect</h1>
            <p>Device Workbench · simulation-only hardware companion</p>
          </div>
        </div>
        <span className="sim-chip">Simulation</span>
      </header>

      <div className="disclaimer" role="note">
        <strong>Simulation only.</strong> Readings are typed by you, not measured from hardware. No device is
        contacted, no alert is delivered, and no safety or certification claim is made.
      </div>

      <div className="stats">
        <div className="stat"><span>Devices</span><strong>{data.devices.length}</strong></div>
        <div className="stat"><span>Online</span><strong>{online}</strong></div>
        <div className="stat"><span>Active alerts</span><strong>{active}</strong></div>
        <div className="stat"><span>Events</span><strong>{data.events.length}</strong></div>
      </div>

      <div className="tabs" role="tablist" aria-label="Workbench views">
        {TABS.map((item, index) => (
          <button
            key={item.id}
            id={`tab-${item.id}`}
            ref={(node) => {
              tabButtons.current[index] = node
            }}
            role="tab"
            type="button"
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className={tab === item.id ? 'tab active' : 'tab'}
            onClick={() => setTab(item.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <main>
        {tab === 'devices' && (
          <div role="tabpanel" id="panel-devices" aria-labelledby="tab-devices">
            <div className="grid">
              {data.devices.map((device) => {
                const values = valuesFor(device.id, device.values)
                return (
                  <section
                    className={device.online ? 'card device-card' : 'card device-card is-offline'}
                    key={device.id}
                    aria-labelledby={`device-${device.id}`}
                  >
                    <header>
                      <div>
                        <h2 id={`device-${device.id}`}>{device.label}</h2>
                        <p className="muted">{device.kind} profile · synthetic readings</p>
                      </div>
                      <div className="badges">
                        {device.activeAlerts.length > 0 && (
                          <span className="badge bad">
                            {device.activeAlerts.length === 1 ? '1 alert' : `${device.activeAlerts.length} alerts`}
                          </span>
                        )}
                        <span className={device.online ? 'badge good' : 'badge warn'}>
                          {device.online ? 'Online' : 'Offline'}
                        </span>
                      </div>
                    </header>
                    <div className="card-body">
                      {!device.online && (
                        <p className="offline-note">
                          Offline: the simulator refuses readings until you mark this device online.
                        </p>
                      )}
                      <div className="field-grid">
                        {Object.keys(device.values).map((field) => {
                          const meta = FIELD_META[field]
                          const options = meta?.options
                          const fieldId = `${device.id}-${field}`
                          const error = errors[device.id]?.[field]
                          const describedBy = error ? `${fieldId}-error` : undefined
                          return (
                            <div className="field" key={field}>
                              <label htmlFor={fieldId}>
                                {meta?.label ?? field}
                                {meta?.unit && <span className="unit"> ({meta.unit})</span>}
                              </label>
                              {options ? (
                                <select
                                  id={fieldId}
                                  value={values[field] ?? ''}
                                  disabled={!device.online}
                                  aria-invalid={error ? true : undefined}
                                  aria-describedby={describedBy}
                                  onChange={(event) => updateDraft(device.id, field, event.target.value, values)}
                                >
                                  {options.map((option) => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  id={fieldId}
                                  type="number"
                                  step="any"
                                  inputMode="decimal"
                                  value={values[field] ?? ''}
                                  disabled={!device.online}
                                  aria-invalid={error ? true : undefined}
                                  aria-describedby={describedBy}
                                  onChange={(event) => updateDraft(device.id, field, event.target.value, values)}
                                />
                              )}
                              {error && <p className="field-error" id={`${fieldId}-error`}>{error}</p>}
                            </div>
                          )
                        })}
                      </div>
                      <div className="card-actions">
                        <button className="btn primary" type="button" disabled={!device.online} onClick={() => apply(device.id, values)}>
                          Apply reading
                        </button>
                        <button className="btn" type="button" onClick={() => toggleOnline(device.id, device.label, device.online)}>
                          {device.online ? 'Mark offline' : 'Mark online'}
                        </button>
                      </div>
                    </div>
                  </section>
                )
              })}
            </div>
          </div>
        )}

        {tab === 'policy' && (
          <div role="tabpanel" id="panel-policy" aria-labelledby="tab-policy">
            <section className="card wide-card" aria-labelledby="policy-title">
              <header>
                <div>
                  <h2 id="policy-title">Threshold policy</h2>
                  <p className="muted">Values apply immediately; the next reading is evaluated against the current policy.</p>
                </div>
              </header>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Rule</th>
                      <th scope="col">Device</th>
                      <th scope="col">Condition</th>
                      <th scope="col">Threshold</th>
                      <th scope="col">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rules.map((rule) => {
                      const draft = ruleDrafts[rule.id] ?? String(rule.value)
                      const error = ruleErrors[rule.id]
                      return (
                        <tr key={rule.id}>
                          <td>{rule.message}</td>
                          <td><code>{rule.deviceKind}</code></td>
                          <td><code>{fieldLabel(rule.field)} {rule.operator} {rule.value}</code></td>
                          <td>
                            <input
                              className="threshold-input"
                              type="number"
                              step="any"
                              value={draft}
                              aria-label={`Threshold for ${rule.message}`}
                              aria-invalid={error ? true : undefined}
                              aria-describedby={error ? `${rule.id}-error` : undefined}
                              onChange={(event) => updateRuleValue(rule.id, event.target.value)}
                            />
                            {error && <p className="field-error" id={`${rule.id}-error`}>{error}</p>}
                          </td>
                          <td>
                            <select
                              className="severity-select"
                              value={rule.severity}
                              aria-label={`Severity for ${rule.message}`}
                              onChange={(event) => store.updateRule(rule.id, { severity: event.target.value as Severity })}
                            >
                              <option value="info">info</option>
                              <option value="warning">warning</option>
                              <option value="high">high</option>
                            </select>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {tab === 'events' && (
          <div role="tabpanel" id="panel-events" aria-labelledby="tab-events">
            <section className="card wide-card" aria-labelledby="events-title">
              <header>
                <div>
                  <h2 id="events-title">Event timeline</h2>
                  <p className="muted">Each transition is recorded once with an idempotency key.</p>
                </div>
                <button className="btn" type="button" onClick={clearEvents} disabled={data.events.length === 0}>
                  Clear events
                </button>
              </header>
              {data.events.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-title">No events yet</p>
                  <p>Apply a reading that crosses a threshold to start the timeline.</p>
                </div>
              ) : (
                <ol className="timeline">
                  {data.events.slice().reverse().map((event) => (
                    <li
                      key={event.id}
                      className={`timeline-item ${event.resolution} ${event.severity}`}
                      title={event.idempotencyKey}
                    >
                      <div className="timeline-top">
                        <span className={event.resolution === 'cleared' ? 'badge info' : `badge ${event.severity}`}>
                          {event.resolution === 'cleared' ? 'cleared' : event.severity}
                        </span>
                        <span className="timeline-device">{event.deviceKind}</span>
                        <time className="timeline-time" dateTime={new Date(event.at).toISOString()}>
                          {formatWhen(event.at)}
                        </time>
                      </div>
                      <p className="timeline-message">{event.message}</p>
                      <p className="timeline-detail">
                        <code>{fieldLabel(event.field)}</code> = {event.value} · threshold {event.operator}{' '}
                        {event.threshold}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}

        {tab === 'export' && (
          <div role="tabpanel" id="panel-export" aria-labelledby="tab-export">
            <section className="card wide-card" aria-labelledby="export-title">
              <header>
                <div>
                  <h2 id="export-title">Event export</h2>
                  <p className="muted">Nex Connect shaped JSON, explicitly marked as simulated.</p>
                </div>
                <span className="badge neutral">{data.events.length} event(s)</span>
              </header>
              <pre className="export" aria-label="Simulated event export JSON">{exportEvents(data)}</pre>
              <div className="export-actions">
                <button className="btn primary" type="button" onClick={downloadExport}>
                  Download JSON
                </button>
                <button className="btn" type="button" onClick={downloadCsv}>
                  Download CSV
                </button>
                <button className="btn" type="button" onClick={resetSimulation}>
                  Reset simulation
                </button>
              </div>
            </section>
          </div>
        )}
      </main>

      <footer className="app-footer">
        <span>Simulation only · no hardware is contacted</span>
        <span>Data stays in this browser</span>
      </footer>

      {notice && (
        <div className={`toast ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          <button className="toast-close" type="button" onClick={() => setNotice(null)} aria-label="Dismiss notification">
            ×
          </button>
        </div>
      )}
    </div>
  )
}
