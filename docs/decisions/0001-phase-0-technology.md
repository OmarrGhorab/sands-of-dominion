# 0001: Blood and Bloodshot are usable

**Status:** accepted, 2027-01-01

Both mandatory technologies were unproven. Phase 0 compiled one Blood module and ran it in Node, Chromium and Wasmtime
with identical checksums, and rendered a Bloodshot effect and model into a Three.js scene.

**Decision.** Keep both as the brief asks. Pin exact versions. Treat cross-host checksums as a required CI check.

**Consequences.** macOS-only Bloodshot features are off the table unless someone renders on a Mac. Fire uses the basic
fluid solver. A Blood upgrade is its own pull request.
