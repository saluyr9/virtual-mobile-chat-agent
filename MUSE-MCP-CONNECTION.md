# External Linux agent connection (MCP)

The Hub exposes an opt-in JSON-RPC tool endpoint at `/mcp` for an external agent such as Muse. It is disabled until both `MUSE_MCP_TOKEN` and `MUSE_OWNER_SESSION_TOKEN` are configured.

- `MUSE_MCP_TOKEN`: a long random secret used as the MCP HTTP Bearer token. Never share it in chats or logs.
- `MUSE_OWNER_SESSION_TOKEN`: a Hub login session token for the account whose phones Muse may operate. Session tokens expire; replace this setting when the session expires.
- Put the Hub behind HTTPS and firewall the endpoint. Do not expose the Docker API or ADB ports publicly.
- Configure Muse's MCP/HTTP tool client to connect to `https://YOUR-HUB-HOST/mcp` and authenticate with `MUSE_MCP_TOKEN`.

Tools exposed: `phones_list`, `phone_create`, `phone_power`, `phone_screen`, `phone_screenshot`, `phone_apps`, `phone_control`, `phone_app_operation`, `task_submit`, `task_status`. `phone_control` accepts validated Android UI action objects; `phone_app_operation` supports launch/install/uninstall package operations. All device actions require explicit phone IDs and ownership checks. Task submissions require explicit phone IDs; the bridge does not select the entire fleet implicitly. These tools act on the authenticated Hub owner account and enforce phone ownership.

The bridge is an opt-in integration layer, not a claim that every Muse deployment supports this transport or that a real Redroid host is operational. Verify Muse's MCP transport compatibility and host deployment before relying on it.

## Current validation notes

The MCP request handler rejects malformed JSON and malformed JSON-RPC requests and validates tool-call arguments. The task tool requires explicit phone IDs. A full Muse-side protocol compatibility check and live Redroid provisioning test must be performed on the configured host; this package does not imply that either was tested here.
