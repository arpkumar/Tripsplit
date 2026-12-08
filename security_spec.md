# TripSplit Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Every unmatched path is denied read and write access.
2. **Verified Users Only**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: User email addresses are stored exclusively in `/users/{userId}/private/profile` and readable/writable only by `request.auth.uid == userId`.
4. **Master Gate Membership**: Access to `/trips/{tripId}/members`, `/stops`, `/expenses`, and `/settlements` strictly validates against the parent `/trips/{tripId}` document's `memberUids` list (or Trip Admin / global admin).
5. **No Blanket Reads**: Listing `/trips` strictly requires `request.auth.uid in resource.data.memberUids`. `/tripInvites` allows single-document `get` by exact join code only (`allow list: if false;`).
6. **Terminal State Locking**: Once a trip has `status == 'closed'`, regular members cannot create, update, or delete stops or expenses; only Trip Admins can reopen or modify closed trip state.
7. **Strict Validation & Immutability**: Every create/update validates full schema, string sizes, array bounds, regex IDs, server `request.time` timestamps, and immutable `createdBy`/`createdAt`/`tripId`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on Trip Create**: Extra `isVerified: true` field on `/trips/trip1` -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Trip Create**: `createdBy` set to another user's UID -> `PERMISSION_DENIED`.
3. **Unverified Email Bypass**: Admin email with `email_verified: false` -> `PERMISSION_DENIED`.
4. **PII Cross-User Read**: User B reading `/users/userA/private/profile` -> `PERMISSION_DENIED`.
5. **Blanket Trip List Scrape**: Listing `/trips` without `memberUids` containment -> `PERMISSION_DENIED`.
6. **ID Poisoning**: Document ID exceeding 128 chars or containing invalid symbols `../bad$id` -> `PERMISSION_DENIED`.
7. **Client Timestamp Tampering**: `createdAt` not matching `request.time` -> `PERMISSION_DENIED`.
8. **Role Escalation by Member**: Regular member updating `/trips/trip1` `adminIds` to include themselves -> `PERMISSION_DENIED`.
9. **Closed Trip Expense Mutation**: Regular member creating/updating an expense on a `status: 'closed'` trip -> `PERMISSION_DENIED`.
10. **Non-Member Subcollection Access**: Outsider reading `/trips/trip1/expenses/exp1` -> `PERMISSION_DENIED`.
11. **Value Poisoning on Expense Update**: Updating `amountCents` to negative or string value -> `PERMISSION_DENIED`.
12. **Invite Code Enumeration**: Running `list` query on `/tripInvites` -> `PERMISSION_DENIED`.
