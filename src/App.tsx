import { useState, useSyncExternalStore } from 'react'

import { DeviceStore, exportEvents } from './core/store'
import type { Severity } from './core/types'

const store = new DeviceStore()

type Tab = 'devices' | 'policy' | 'events' | 'export'

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function App() {
  const data = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const [tab, setTab] = useState<Tab>('devices')
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({})
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)

  const active = data.devices.filter((device) => device.activeAlerts.length > 0).length
  const online = data.devices.filter((device) => device.online).length

  const valuesFor = (deviceId: string, values: Record<string, number>) => {
    if (drafts[deviceId]) return drafts[deviceId]
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]))
  }

  const apply = (deviceId: string, values: Record<string, string>) => {
    try {
      const parsed = Object.fromEntries(
        Object.entries(values).map(([key, value]) => {
          const numeric = Number(value)
          if (!Number.isFinite(numeric)) throw new Error(`${key} must be a number`)
          return [key, numeric]
        }),
      )
      const produced = store.applyReading(deviceId, parsed)
      setNotice({
        kind: 'info',
        text: produced.length === 0 ? 'Reading accepted — no threshold crossed' : `${produced.length} event(s) recorded`,
      })
    } catch (error) {
      setNotice({ kind: 'error', text: message(error) })
    }
  }

  return (
    <div className="shell">
      <header className="hero">
        <div className="hero-mark">N</div>
        <div>
          <h1>Nex Connect · Device Workbench</h1>
          <p>Simulation-only workspace for the three Nex hardware hypotheses.</p>
        </div>
      </header>

      <div className="disclaimer">
        <strong>Simulation only.</strong> These readings are typed by you, not measured from hardware. No device is
        contacted, no alert is delivered, and no safety or certification claim is made.
      </div>

      <div className="stats">
        <div className="stat"><span>Devices</span><strong>{data.devices.length}</strong></div>
        <div className="stat"><span>Online</span><strong>{online}</strong></div>
        <div className="stat"><span>Active alerts</span><strong>{active}</strong></div>
        <div className="stat"><span>Events</span><strong>{data.events.length}</strong></div>
      </div>

      <nav className="tabs">
        {(['devices', 'policy', 'events', 'export'] as Tab[]).map((item) => (
          <button key={item} className={tab === item ? 'tab active' : 'tab'} onClick={() => setTab(item)} type="button">
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </nav>

      <main>
        {tab === 'devices' && (
          <div className="grid">
            {data.devices.map((device) => {
              const values = valuesFor(device.id, device.values)
              return (
                <section className="card" key={device.id}>
                  <header>
                    <div>
                      <h2>{device.label}</h2>
                      <p className="muted">{device.kind} profile · synthetic readings</p>
                    </div>
                    <span className={`badge ${device.activeAlerts.length ? 'bad' : device.online ? 'good' : 'warn'}`}>
                      {device.activeAlerts.length ? 'alert' : device.online ? 'online' : 'offline'}
                    </span>
                  </header>
                  <div className="card-body">
                    {Object.keys(device.values).map((field) => (
                      <label key={field}>
                        {field}
                        <input
                          type="number"
                          step="any"
                          value={values[field] ?? ''}
                          onChange={(event) =>
                            setDrafts((current) => ({
                              ...current,
                              [device.id]: { ...values, [field]: event.target.value },
                            }))
                          }
                        />
                      </label>
                    ))}
                    <div className="row gap">
                      <button className="primary" type="button" onClick={() => apply(device.id, values)}>
                        Apply reading
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            store.setOnline(device.id, !device.online)
                            setNotice({ kind: 'info', text: `${device.label} connectivity toggled` })
                          } catch (error) {
                            setNotice({ kind: 'error', text: message(error) })
                          }
                        }}
                      >
                        {device.online ? 'Mark offline' : 'Mark online'}
                      </button>
                    </div>
                  </div>
                </section>
              )
            })}
          </div>
        )}

        {tab === 'policy' && (
          <section className="card wide-card">
            <header><h2>Thresholds</h2><p className="muted">Edit a threshold, then apply a new reading to evaluate it.</p></header>
            <table>
              <thead><tr><th>Rule</th><th>Device</th><th>Condition</th><th>Threshold</th><th>Severity</th></tr></thead>
              <tbody>
                {data.rules.map((rule) => (
                  <tr key={rule.id}>
                    <td>{rule.message}</td>
                    <td><code>{rule.deviceKind}</code></td>
                    <td><code>{rule.field} {rule.operator} ?</code></td>
                    <td>
                      <input
                        type="number"
                        step="any"
                        value={rule.value}
                        onChange={(event) => store.updateRule(rule.id, { value: Number(event.target.value) })}
                      />
                    </td>
                    <td>
                      <select
                        value={rule.severity}
                        onChange={(event) => store.updateRule(rule.id, { severity: event.target.value as Severity })}
                      >
                        <option value="info">info</option>
                        <option value="warning">warning</option>
                        <option value="high">high</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {tab === 'events' && (
          <section className="card wide-card">
            <header>
              <h2>Event timeline</h2>
              <div className="row gap">
                <p className="muted">Each transition is recorded once with an idempotency key.</p>
                <button type="button" onClick={() => store.clearEvents()}>Clear events</button>
              </div>
            </header>
            {data.events.length === 0 ? (
              <p className="muted pad">No events yet. Apply a reading that crosses a threshold.</p>
            ) : (
              <table>
                <thead><tr><th>When</th><th>Device</th><th>Resolution</th><th>Severity</th><th>Detail</th></tr></thead>
                <tbody>
                  {data.events.slice().reverse().map((event) => (
                    <tr key={event.id}>
                      <td className="nowrap">{new Date(event.at).toLocaleString()}</td>
                      <td><code>{event.deviceKind}</code></td>
                      <td>{event.resolution}</td>
                      <td><span className={`badge ${event.severity}`}>{event.severity}</span></td>
                      <td>{event.message} · {event.field}={event.value} ({event.operator} {event.threshold})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        {tab === 'export' && (
          <section className="card wide-card">
            <header><h2>Event export</h2><p className="muted">Nex Connect shaped JSON, explicitly marked as simulated.</p></header>
            <pre className="export">{exportEvents(data)}</pre>
            <div className="row gap">
              <button
                className="primary"
                type="button"
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([exportEvents(data)], { type: 'application/json' }))
                  const anchor = document.createElement('a')
                  anchor.href = url
                  anchor.download = 'nex-device-events-simulation.json'
                  anchor.click()
                  setTimeout(() => URL.revokeObjectURL(url), 1000)
                }}
              >
                Download JSON
              </button>
              <button type="button" onClick={() => store.reset()}>Reset simulation</button>
            </div>
          </section>
        )}
      </main>

      {notice && (
        <div className={`toast ${notice.kind}`} role="status">
          {notice.text}
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
        </div>
      )}
    </div>
  )
}
