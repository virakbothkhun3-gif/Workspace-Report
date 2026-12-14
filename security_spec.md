# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. All operational collections (`pos_uat`, `integration`, `vendor_information`, `master_lists`) are scoped under `/workspaces/{workspaceId}` and require an authenticated, email-verified user who is a verified member of `/workspaces/{workspaceId}/members/{uid}` (or the bootstrapped workspace admin).
2. A user registering themselves in `/workspaces/{workspaceId}/members/{memberId}` can only create a document whose ID equals `request.auth.uid`, `uid == request.auth.uid`, and `role == 'member'` (preventing privilege escalation).
3. Every write must use server timestamps (`request.time`) for `updatedAt` / `joinedAt`, bind `updatedBy == request.auth.uid`, pass strict schema & key allowlists (`hasAll` + `hasOnly`), and respect string length bounds matching `firebase-blueprint.json`.
4. All document IDs (`workspaceId`, `memberId`, `uatId`, `liveId`, `vendorId`, `listKey`) must pass `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `size() <= 128`).
5. Once a `pos_uat` terminal reaches `returnDate != ''` (returned), only an admin or explicit un-return action is restricted, and standard updates must explicitly declare allowed `affectedKeys()`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/workspaces/pos-ops-main/pos_uat/uat-001` -> `PERMISSION_DENIED`.
2. Authenticated non-member listing `/workspaces/pos-ops-main/integration` -> `PERMISSION_DENIED`.
3. Unverified email (`email_verified: false`) attempting to create `pos_uat` doc -> `PERMISSION_DENIED`.
4. Self-assigned admin role (`role: 'admin'`) when creating `/workspaces/pos-ops-main/members/{uid}` -> `PERMISSION_DENIED`.
5. Member attempting to create `/members/{otherUid}` -> `PERMISSION_DENIED`.
6. Shadow field injection (`isAdmin: true` or `extraField: 1`) in `pos_uat` create -> `PERMISSION_DENIED`.
7. Spoofed `updatedBy` (`updatedBy: 'someone-else'`) on `integration` write -> `PERMISSION_DENIED`.
8. Client-spoofed `updatedAt` (non-`request.time` timestamp) on `vendor_information` update -> `PERMISSION_DENIED`.
9. Oversized string (> 500 chars in `remarks` or > 80 chars in `tid`) -> `PERMISSION_DENIED`.
10. Invalid document ID containing path/junk characters (`bad/id!@#`) -> `PERMISSION_DENIED`.
11. Unbounded or non-string array element in `master_lists` (`items: []` or `items.size() > 200` or `items: [123]`) -> `PERMISSION_DENIED`.
12. Mutating `ownerId` on `/workspaces/{workspaceId}` update -> `PERMISSION_DENIED`.
