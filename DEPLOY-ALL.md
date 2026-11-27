# Virtual Mobile Chat Agent — deployment

## One-command host deployment

On a dedicated compatible Ubuntu/Debian Linux host, run from the project after extracting it:

```bash
sudo bash deploy/complete-install.sh
```

This installs Docker/ADB and the loopback Docker API bridge, configures Redroid as the provider, creates the data directory, installs project dependencies, and installs the Hub as a persistent systemd service. Optional local AI model setup: `sudo bash deploy/complete-install.sh --local-ai` (downloads Ollama and the local model; uses host storage/RAM/CPU). Internet access should be provided through HTTPS reverse proxy before exposing the chat UI publicly.

## Install the app server

On the Hub server, install Node.js 22+, then in this project directory:

```bash
cp .env.example .env
mkdir -p data
npm install
```

## Configure real Redroid Android phones (Ubuntu/Debian host)

Run the host installer on the Linux host that will run Android containers (root privileges required):

```bash
sudo bash deploy/install-redroid-host.sh
```

The installer installs Docker, ADB and a loopback-only Docker API bridge (`127.0.0.1:2375`). It never binds the Docker API to public interfaces. Redroid requires compatible binder/binderfs kernel support, privileged containers, virtualization/container compatibility and enough CPU/RAM/storage; a VPS/container sandbox without those facilities will not boot Android.

On the Hub server, set `.env` to the provider values in the supplied example. Keep the Redroid Docker endpoint local/private; do not expose Docker or ADB ports to the public internet. `PROVIDER_MODULE` registers the Redroid provider. For the default configuration, `REDROID_ADB_HOST=127.0.0.1` assumes the Hub and Redroid Docker host are the same machine.

## Optional local autonomous AI (no paid API)

Install Ollama from its official installer on the same server, then:

```bash
bash deploy/setup-free-agent.sh
```

Set `LOCAL_AI_ENABLED=1` in `.env`. The model is downloaded locally; it is not an unlimited or zero-resource service. The model can make errors and should not be trusted with passwords, payment, security changes or destructive actions.

## Start / stop

```bash
npm install
npm run hub:start
```

Open `http://SERVER:3000` only behind a suitable HTTPS reverse proxy for internet use. Register the Hub account, create a phone, wait for provider provisioning, start the phone, and use commands or the optional agent. The Hub uses `data/hub.db` by default; back it up before updates. `/healthz` checks the process/database; `/readyz` also checks provider reachability.

## Chat commands

- `create phone`, `start phone 1`, `stop phone 1`, `restart phone 1`
- `open Chrome on phone 1`, `tap 250,600 on phone 1`, `tap text Sign in on phone 1`
- `read screen phone 1`, `screenshot phone 1`, `wifi status phone 1`
- `list apps on phone 1`, `launch com.example on phone 1`, `uninstall com.example on phone 1`
- `find app Firefox` — searches the official F-Droid repository index
- `install fdroid org.mozilla.fennec_fdroid on phone 1` — package must match an indexed package result; installation checks index SHA-256
- The autonomous agent can use `search_fdroid` to discover indexed app names, then install the exact package using `install_fdroid_app`; the returned search results are included in its next planning observation
- `install APK https://public-host/path.apk on phone 1` — direct URL is allowed only for provider-supported HTTPS installs
- With local AI enabled, natural-language objectives can be queued to the agent, which plans, observes, acts and verifies. Phone selection is explicit; it does not automatically target every device.

## Testing

```bash
npm run hub:test
npm run hub:doctor
npm run test:real-redroid  # only on the configured Redroid host; creates test phones and installs F-Droid
npm run build
npm run lint
```

Mock tests do not prove real Redroid operation. Live checks must be run on the compatible host: create/boot a phone, verify `sys.boot_completed`, install and launch an APK, test screen read/taps/Wi-Fi where supported, stop/restart and check data persistence, test recovery, and gradually increase concurrency while measuring memory/CPU. Simultaneous phone count is host-resource-limited.

## Install the Hub as a persistent systemd service

After extracting the project and installing the host prerequisites, run this from the project root:

```bash
sudo bash deploy/install-hub-service.sh
```

The installer creates a random `HUB_SECRET_KEY` if one is missing, switches the Hub to production mode, enables HTTPS-proxy enforcement, installs dependencies, and enables the systemd service. Put the service behind an HTTPS reverse proxy before exposing it to the Internet; do not expose the Docker API or ADB ports publicly. The reverse proxy must send `X-Forwarded-Proto: https` and only the trusted proxy should be allowed to reach the Hub.

Inspect the service:

```bash
sudo systemctl status virtual-mobile-agent
sudo journalctl -u virtual-mobile-agent -f
curl -fsS http://127.0.0.1:3000/healthz
bash deploy/doctor.sh
```

The Hub and Docker host need to be on the same machine for the provided loopback Docker API bridge and default ADB mapping. For split-host deployment, use a private network and a TLS-authenticated Docker API; never open Docker/ADB to the public Internet.


## Live Redroid verification

On the configured host, run `npm run test:real-redroid`. It creates two disposable real Redroid devices, verifies Docker/provider reachability, boot, screenshot/UI reading, APK installation from the F-Droid repository, package isolation, and restart persistence. The test deletes its devices at completion. This test is opt-in and does not run against simulator providers.
