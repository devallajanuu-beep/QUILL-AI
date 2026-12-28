# Security Specification — QuillMark

## 1. Data Invariants
1. An `Assignment` document is private to its `ownerId`; only the authenticated owner with a verified email can read, list, create, update, or delete it.
2. `SharedAssignment` documents contain NO answer keys (`correctIndex`, `explanation`, `sampleAnswer`, or `rubric`). Only exact `get` lookups by `shareCode` are allowed; `list` is explicitly denied to prevent scraping.
3. A `Submission` under `/assignments/{assignmentId}/submissions/{submissionId}` can only be created by an authenticated student matching `studentId == request.auth.uid`, and only when either the student owns the parent assignment (practice mode) OR supplies an active `shareCode` matching `assignmentId` in `/sharedAssignments/{shareCode}`.
4. On `create`, `createdAt == request.time` and `updatedAt == request.time`. On `update`, `createdAt`, `ownerId`, `assignmentId`, and `studentId` are immutable, and `updatedAt == request.time`.
5. Once a `Submission` reaches `status == 'graded'`, it is terminally locked against further updates.
6. All document IDs match `^[a-zA-Z0-9_\-]+$` (and `shareCode` matches `^[A-Z0-9]{6}$`) with bounded lengths.

## 2. Dirty Dozen Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated read** of `/assignments/a1`.
2. **Owner spoofing on create**: `ownerId: "victim-uid"` when `request.auth.uid == "attacker-uid"`.
3. **Shadow field on create**: adding `isAdmin: true` to an `Assignment`.
4. **Cross-user assignment read**: `get` on `/assignments/a1` owned by another user.
5. **Unscoped list query**: `list` on `/assignments` without `where('ownerId', '==', auth.uid)`.
6. **Scrape shared quizzes**: `list` on `/sharedAssignments`.
7. **ID poisoning**: creating `/assignments/<150-char-invalid-id!@#>` document.
8. **Fake timestamp**: creating an `Assignment` with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
9. **Oversized array**: `mcqs` array with 25 items (> 20 max).
10. **Answer-key injection on submission create**: student creating a `Submission` with `status: "graded"` and `totalScore: 100` for someone else's shared assignment.
11. **Mutating graded submission**: updating `totalScore` on a `Submission` whose existing `status == "graded"`.
12. **Unverified email write**: creating an `Assignment` when `request.auth.token.email_verified == false`.
