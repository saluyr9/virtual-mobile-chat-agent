# FREE VIRTUAL MASTER — UNINSTALLATION & CLEANUP

To completely remove the Redroid container, agent, and optionally persistent storage:

### Step 1: Stop and remove containers and processes
```bash
./stop-android.sh
docker rm -f virtual-master-redroid virtual-master-agent 2>/dev/null || true
```

### Step 2: Remove downloaded Docker images
```bash
docker rmi -f redroid/redroid:13.0.0-latest redroid/redroid:13.0.0-arm64 2>/dev/null || true
```

### Step 3: Remove persistent Android data partition (CAUTION: Deletes all user data)
```bash
sudo rm -rf /var/data/virtual_master_android
```

### Step 4: Close ADB firewall rule if opened
```bash
sudo ufw delete allow 5555/tcp 2>/dev/null || true
```
