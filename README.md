# Nex Connect · Device Workbench

A **simulation-only** companion for the three Nex hardware hypotheses (NexStore Sentinel, NexLeak Guard,
NexPower Watch). It lets you validate the alert → evidence → export workflow without buying or wiring hardware.

> This app never reads a real sensor, never sends an alert, and makes no safety or certification claim.
> Every event is labelled `source: simulation` in the UI and in exports.

## Run

```bash
npm install
npm run dev
```

## Verify

```bash
npm run verify   # typecheck + tests + production build
```

## What works

- Three device profiles with editable synthetic readings (temperature/humidity/door, water presence, power presence).
- Threshold policy with editable values and severities.
- Transition-based events: an alert fires once when a condition becomes active, records a `cleared` event when it
  resolves, and can fire again on a new incident. Each event has a stable idempotency key.
- Missing readings are unknown, not cleared: a reading that omits a field keeps that rule's alert state (and does
  not retrigger it later).
- Connectivity toggle: offline devices refuse readings instead of pretending to accept them.
- Event timeline and a Nex Connect-shaped JSON export with an explicit simulation disclaimer, plus an RFC 4180
  CSV export (quoted cells) for spreadsheets.

## Relationship to the hardware documents

The hardware products remain **prototype hypotheses** in `07-documentation/HARDWARE_PRODUCT_*.md`. No purchase,
fabrication, mains work or safety certification is authorised by this tool. Use it to rehearse the workflow, not
to claim that a real condition was detected.

## Firebase

- **Project / site:** none assigned - Nex Connect has no Firebase Hosting site yet.
- **Web config:** none checked in.
- **When hosting is needed:** add a Hosting site inside an existing project (for example `nexhub-github`), then authorize its `.web.app` domain under Authentication -> Settings -> Authorized domains.
- **Project quota:** new Firebase projects cannot be created (the org is at its 9-project limit), so sites live inside existing projects.
