# Fleet v2 verification — 2026-11-27 (round 3, independent re-check)

The v2 contributor-node layer was NOT taken on trust: the code was read
critically, the suites were re-run, and adversarial probes were run against
the enrolment, credential, heartbeat and estimator code paths. Two real
bugs were found and fixed; everything else checked out as claimed.

## Test counts OBSERVED in this verification (not the builder's claims)

- `node --test fleet-agent.test.mjs fleet.test.mjs` → 22/22 before the
  fixes (11 agent + 11 fleet — matches the v2 claim); **25/25 after**
  (+2 regression tests, +1 catalog-taxonomy test).
- `npm run hub:test` (project root) → **235 tests, 233 pass, 0 fail,
  2 skipped** = the claimed 232/230/0/2 plus the 3 new tests. Zero
  regressions.

## Bugs found and fixed

1. **Enrolment token type confusion** (`fleet-provider.mjs`
   `agentRegister`). The presented token was coerced with
   `String(enrollmentToken || '')` before the timing-safe comparison, so
   a non-string value whose `toString()` returns the secret was ACCEPTED
   (reproduced with a probe object). Not reachable through the HTTP JSON
   surface (JSON.parse cannot produce a custom `toString`), but a real
   weakness in a security-critical public method. Fix: the presented
   token must be a string, otherwise it is treated as empty and refused.
   Regression test: "agent enrolment: non-string token values are
   refused, never coerced".
2. **Estimator could be inflated by an inconsistent host report**
   (`fleet-capacity.mjs`). When `freeRamMb` was reported, it was used as
   the capacity basis even when it exceeded `totalRamMb` (probe:
   total 4096 / free 999999 → 64 light devices claimed on a 4 GB host).
   Free RAM is a subset of total RAM by definition. Fix: clamp the basis
   to `min(freeRamMb, totalRamMb)` when total is known. Regression test:
   "a freeRamMb report greater than totalRamMb is clamped to total".

## Areas checked — NO bug found

- **Node token verification** (`fleet-nodes.mjs`): `verifyCredential`
  requires a non-empty string, compares SHA-256 hashes with
  `crypto.timingSafeEqual` (length-guarded). Probes with empty/null/
  number/object/undefined tokens all return false, no throw.
- **Revocation**: `revokeNode` deletes the credential hash and disables
  the node; heartbeats afterwards throw "no agent credential", the old
  token never verifies again, and the node receives no new allocations.
- **Heartbeat without agent credentials** (operator-registered nodes):
  refused with a named error.
- **Planted credential hash**: an enrolment payload carrying its own
  `credentialHash` field cannot plant it — `issueCredential` overwrites
  it with the hash of the freshly issued token (probe-verified).
- **Credential leakage**: after a real enrolment, `JSON.stringify` of
  `listNodes()`, `fleetCapacity()`, a `registerNode` return value and a
  full `healthCheck()` result contains neither the `credentialHash` key,
  the hash value, nor the plaintext token. `fleet_metrics` (ext.mjs)
  exposes only phone/task counts. The internal `registry.get()` does
  return the hash — it is the registry's own record API and is never
  serialised to a client directly.
- **Capacity estimator inputs**: negative, NaN, string-typed, null and
  array hosts all degrade to 0 devices without throwing; disk bound is
  honoured (it is one of the three minima); the reserve is applied once
  (max(2048 MB, 20% of total)); a binder host WITHOUT Docker is
  incompatible (`compatible = docker && engine !== 'none'`); KVM-only →
  `emulator` engine; neither → incompatible with named reasons.
- **HTTP agent endpoints** (server.mjs): rate-limited, body capped at
  1e5 bytes (413), fleet-provider check returns 503 when PROVIDER is not
  fleet, enrolment/token failures map to 403. (Observation only: the
  endpoints do not restrict the HTTP method — a token-less or wrong-token
  request of any method is still refused, so this is not a bypass.)
- **Node agent** (`deploy/fleet/node-agent.mjs`): token file is written
  with mode 0600 AND `chmodSync(0600)` afterwards (covers a pre-existing
  file); the Docker probe has a 5 s timeout (no hang); on a revocation
  response the heartbeat handler recognises the hub's error text and
  stops the agent with exit 1; it opens no listeners.

## Known trust assumption (documented, not changed)

An enrolment-token holder may declare an explicit `maxDevices` above the
estimator's recommendation and it is respected (v2 design decision,
covered by an existing test). A dishonest declaration cannot create fake
devices: allocation attempts hit the node's real backend and fail
honestly. The enrolment token is therefore a trust credential — hand it
only to contributors you accept, and revoke nodes that misreport.

## Round-3 catalog taxonomy (this verification round)

`resource-catalog.json` entries gained a `category` field from the
8-value taxonomy; `freeStatus` is unchanged. Mapping applied:
verified-usable four → `FREE BUT LIMITED` (real, but test runs /
sessions / CI only — none is a compatible persistent node);
user-owned hardware nodes → `VERIFIED FREE AND COMPATIBLE` (the only
such entry); Oracle Always Free → `CARD REQUIRED`; Azure for Students
and NSF ACCESS/NAIRR/Chameleon → `FREE BUT NOT YET TECHNICALLY
VERIFIED`; Genymotion, VSPhone, Redfinger, AWS Device Farm, Appetize →
`PAID`; GCP free tier, Colab, Kaggle, HF Spaces, Render, MyAndroid.org →
`UNSUITABLE`. No catalog entry is a shut-down service, so
`SHUTDOWN OR NO LONGER AVAILABLE` currently counts 0 (it remains in the
allowed set for future entries). `catalogSummary()` now also returns
`byCategory` (4 / 2 / 1 / 1 / 5 / 6 across the non-zero categories,
summing to 19), and the `fleet_catalog` MCP tool serves it automatically
because it returns `catalogSummary()` plus the entries. A test asserts
every entry's category is in the allowed set and the counts add up.

## Readiness verdict

**Ready to accept the first compatible external machine**, at the same
honesty standard as the rest of this project: the enrolment, credential,
heartbeat, revocation, estimator and catalog code paths are verified by
tests and probes, and no credential material leaks into any public view.
What remains is operational, and only the owner can do it:

1. Run the hub with `PROVIDER=fleet` and set `FLEET_ENROLLMENT_TOKEN`
   (a secret the owner chooses) in the hub's environment. Until then,
   agent enrolment fails closed by design, and the live hub still runs
   its current provider.
2. The first contributor machine must genuinely be Android-capable
   (Docker + binder for Redroid, prepared with
   `deploy/fleet/setup-android-node.sh`) and its owner must establish
   the SSH tunnel for the Docker/ADB control path, per
   `deploy/fleet/CONTRIBUTOR_GUIDE.md`. The agent handles enrolment,
   host reporting and heartbeats only — it does not tunnel.
3. A successful enrolment from a genuinely capable machine is still
   untested (none exists yet) — the first real node is the first live
   exercise of that path, exactly as with the oci/remote-adb providers.
