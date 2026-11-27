# Phase 8 — Network provider integration

- Added an explicit `mock` (simulation-only) and `controller` network provider.
- Added an optional operator-owned HTTPS controller adapter with bounded requests, bearer authentication from server environment, and fixed relative API paths. User-supplied profiles cannot select arbitrary URLs.
- Network profile configuration remains AES-256-GCM encrypted at rest. Public network responses never expose profile configuration or controller credentials.
- Assignment to a phone is owner-scoped and is sent to the controller before the local association is committed. Controller failure leaves the local assignment unchanged.
- Health checks distinguish simulated status from live controller-confirmed status; errors become `unavailable` and are audited.
- No VPN tunnel, WireGuard interface, proxy, DNS, or Android per-app routing is installed by this adapter. Those require a separately deployed controller with device/host integration. No controller is bundled or enabled by default.

## Configure

Set `NETWORK_CONTROLLER_URL` to the base HTTPS URL and `NETWORK_CONTROLLER_TOKEN` to a strong bearer token in the server environment. The controller must implement:

- `GET /v1/networks/{controllerNetworkId}/check` -> JSON `{ "ok": true, "detail": "..." }`
- `POST /v1/networks/{controllerNetworkId}/assign` with JSON `{ "phoneId": "..." }` (or null) -> JSON `{ "ok": true }`

Create a network with provider `controller` and encrypted config `{ "controllerNetworkId": "..." }`. Use `mock` for local UI/testing only; it never routes traffic. Use HTTPS and restrict the controller token to the minimum required operations.
