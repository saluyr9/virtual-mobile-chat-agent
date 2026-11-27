# MCP bridge tool expansion

The MCP bridge now advertises additional tools for external Linux agents:

- `phone_screenshot`: capture a screen for an owned phone.
- `phone_control`: validated single-step actions, with busy-phone and ownership checks enforced by the Hub.
- `phone_app_operation`: launch/install/uninstall package operations through the Hub.

These are served through the existing token-gated `/mcp` JSON-RPC bridge. Configure HTTPS, `MUSE_MCP_TOKEN`, and a valid `MUSE_OWNER_SESSION_TOKEN`; do not expose Docker or ADB publicly. Tool availability does not prove Muse compatibility until tested against the target Muse runtime.

## Bridge input hardening (this update)

- Invalid JSON returns JSON-RPC parse error instead of bubbling into the general HTTP handler.
- Non-JSON-RPC request bodies are rejected.
- MCP tool arguments must be objects, and `task_submit` now validates a non-empty instruction and explicit, non-empty phone ID list before filtering or creating work.
- A bridge tool call must select every phone ID explicitly; it cannot implicitly fan out to the fleet.

## Deployment still requires host-side configuration

This source package does not contain a cloud host, Google OAuth credentials, Muse runtime, or Docker/Redroid host. Production validation therefore requires setting the owner session and MCP token on the actual host, TLS termination, and a live Redroid test. App Google sign-in is not implemented by this MCP update; existing external-account OAuth linking is a different feature.
