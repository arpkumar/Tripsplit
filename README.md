# TripSplit — Collaborative Multi-Stop Group Trip Planner & Expense Settlement

TripSplit is a responsive, collaborative group trip planner and deterministic expense settlement web application designed for realistic multi-stop journeys where travelers join late, leave early, change travel modes mid-trip, and edit expenses even when mobile connectivity drops.

## Core Features

1. **Trip & Group Management**
   - Create trips with name, origin, destination, start/end dates, and base currency (`INR`, `USD`, `EUR`, `GBP`, `JPY`, `AED`, `SGD`, `AUD`, `CAD`).
   - Invite collaborators via shareable link (`?join=CODE`) or 8-character join code.
   - Automatic join timestamp recording for mid-trip joiners and exit timestamp recording for members marked as left/inactive.
   - Role-based access control: **Trip Admin** (manages members, roles, trip settings, close/reopen, and explicit late-joiner overrides) and **Member**.
   - Live multi-user synchronization via Firebase Firestore (`onSnapshot`) + pre-filled **Rajasthan Winter Circuit** demo trip ready immediately on load.

2. **Multi-Stop Route Planning**
   - Supports origin, destination, and unlimited intermediate stops.
   - Add, edit, remove, reorder, and **insert new stops directly between any two existing stops**.
   - Per-leg travel mode selection (`Car / Cab`, `Bus`, `Train`, `Flight`, `Bike / Two-wheeler`, `Walking`, `Ferry / Boat`) with duration estimates.
   - Interactive route schematic showing leg modes, travel durations, and per-stop spend totals, plus built-in curated local places & food guides.

3. **Deterministic Expense Splitting & Edge Cases**
   - Categories (`Stay`, `Food & Dining`, `Transport`, `Activities`, `Shopping`, `Other`), upfront fixed costs vs. on-trip expenses, and Equal or Exact splits.
   - **Late Joiner & Early Leaver Rule**: Members who joined after an expense date or left before an expense date are automatically excluded by default with an inline explanation; Trip Admins can explicitly override when needed.
   - **Exact Penny Rounding**: All money is stored and computed in integer minor units (paise/cents) using a deterministic largest-remainder allocation so shares always sum strictly to 100% of the expense total (e.g., `₹100.00 / 3 = ₹33.34 + ₹33.33 + ₹33.33`).
   - **Payer-in-Split & Partial Participation**: Payers never owe themselves their own share, and excluded members are unaffected.

4. **Live Balances, End-of-Trip Analysis & Minimised Settlement**
   - Real-time running net balance (`Paid`, `Consumed`, `Net Balance`) per member.
   - Recharts visualizations: **Category-wise Breakdown**, **Day-wise Spending Trend**, and **Who Paid vs. Actual Consumption**.
   - **Debt Simplification**: Eliminates circular debts (`A → B → C → A` reduces to 0 transfers) using exact offsetting pair matching followed by greedy largest-debtor to largest-creditor matching (`<= N - 1` transfers).
   - Trip Admin close/reopen workflow with settlement completion tracking and WhatsApp/UPI-ready copyable summary.

5. **Offline Synchronization, Conflict Resolution & Data Backups**
   - Multi-tab Firestore IndexedDB offline cache paired with a durable local mutation outbox queue.
   - Full error classification (`OFFLINE`, `PERMISSION_DENIED`, `VERSION_CONFLICT`, `QUOTA_EXCEEDED`, `VALIDATION_FAILED`) with capped exponential backoff retry and recovery controls.
   - Optimistic concurrency detection (`baseVersion < remoteVersion`) with side-by-side **Keep Local**, **Accept Remote**, and **Smart Merge** conflict resolution.
   - Automatic local snapshots before destructive actions, manual restore points, **FNV-1a checksum-verified JSON backup export/import** with strict schema validation, and **CSV ledger export**.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (with persisted Light & Dark theme support), Lucide Icons, Recharts
- **Backend & Real-Time Sync**: Firebase Authentication (Google Sign-In) & Cloud Firestore with hardened ABAC security rules (`firestore.rules`)
- **Testing**: Node built-in test runner (`node:test`) via `tsx`

## Extra Features Implemented

- **Trip Budget Guardrail & Daily Burn-Rate Tracker**: Set an optional total trip budget when creating or editing a trip, and track live utilization, remaining headroom, daily burn rate vs. daily allowance, and accessible `On track` / `Approaching limit` / `Over budget` status across Overview and Analytics.
- **Multi-Currency Expense Entry & Live Converter**: Log expenses paid in foreign currencies (`USD`, `EUR`, `GBP`, `JPY`, `AED`, `SGD`, `AUD`, `CAD`, `INR`) with editable exchange rates inside the Expense modal, automatically converting into exact integer minor units in the trip's base currency with an audit trail tag in notes.
- **Settlement Payment History with 1-Click Undo, Individual Debtor Reminders & Printable PDF Reports**: Copy ready-to-send payment reminders per transfer, review recorded settlements with safe 1-click Undo (backed by an automatic snapshot), and print or save a clean end-of-trip PDF report via dedicated `@media print` layout styling.
- **Light & Dark Mode**: Instant theme switching with `localStorage` persistence, system preference detection, flash-free initial paint, and theme-aware Recharts data visualizations.
- **Admin Trip Settings & Live Route Endpoint Sync**: Trip Admins can edit trip name, origin, destination, travel dates, base currency, and budget guardrail, with origin/destination automatically synced whenever stops are reordered or modified.
- **Built-in Local Places & Food Guide**: Curated city sightseeing recommendations, local dishes, and transit duration estimates per route stop.
- **Offline Sync Queue & 3-Way Conflict Resolution**: Durable mutation queue with offline simulation toggle, exponential backoff retry, real Firestore `VersionConflictError` remote snapshot capture, and Keep Local / Accept Remote / Smart Merge resolution for concurrent edits.
- **Checksum-Verified Backups & Exports**: Auto-snapshots before destructive actions, FNV-1a checksum-verified JSON backup export/import with dry-run schema validation, and CSV ledger/settlement exports.

## Environment Variables & Setup

See `.env.example` for optional runtime variables (no secrets are committed to source control; Firebase web configuration is loaded from `firebase-applet-config.json`).

```bash
npm install
npm run dev
```

Run deterministic unit tests:

```bash
npx --yes tsx --test src/utils/ledger.test.ts src/utils/syncAndBackup.test.ts firestore.rules.test.ts
```

Verify Firestore security rules with ESLint:

```bash
npx eslint firestore.rules
```
