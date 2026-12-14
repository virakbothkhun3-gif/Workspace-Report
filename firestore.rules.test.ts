/**
 * Security Rules Test Specification (Phase 0 TDD)
 * Verifies that all 12 Dirty Dozen adversarial payloads are rejected with PERMISSION_DENIED
 * against firestore.rules when run with @firebase/rules-unit-testing.
 */

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated read on pos_uat', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Non-member list query on integration', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Unverified email write on pos_uat', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Self-assigned admin role in members', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Cross-UID member creation', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow field injection on pos_uat create', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Spoofed updatedBy on integration write', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Client-forged updatedAt timestamp on vendor update', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized string payload beyond maxLength', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Invalid document ID with special characters', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Invalid or empty master_lists items array', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Immutable ownerId modification on workspace', expected: 'PERMISSION_DENIED' },
] as const;
