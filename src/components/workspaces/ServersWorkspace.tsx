/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Server,
  Cpu,
  HardDrive,
  Activity,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Copy,
  Check,
  Shield,
  Key,
  Terminal,
  ExternalLink,
  Plus,
  Play,
  Layers,
} from 'lucide-react';

interface ServersWorkspaceProps {
  onOpenProviderModal: () => void;
  onOpenInfrastructureModal: () => void;
  pairingToken: string;
}

export const ServersWorkspace: React.FC<ServersWorkspaceProps> = ({
  onOpenProviderModal,
  onOpenInfrastructureModal,
  pairingToken,
}) => {
  const [copied, setCopied] = useState(false);
  const [providers, setProviders] = useState<any[]>([]);
  const [agentStatus, setAgentStatus] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);

  const scriptCommand = `curl -fsSL ${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}/install-agent.sh | bash -s -- --token ${pairingToken}`;

  const loadServerData = async () => {
    setLoading(true);
    try {
      const [provRes, agentRes] = await Promise.all([
        fetch('/api/providers').catch(() => null),
        fetch('/api/agent/status').catch(() => null),
      ]);
      if (provRes && provRes.ok) {
        const data = await provRes.json();
        setProviders(data.providers || []);
      }
      if (agentRes && agentRes.ok) {
        const data = await agentRes.json();
        setAgentStatus(data);
      }
    } catch {
      // Fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServerData();
  }, []);

  const copyScript = () => {
    navigator.clipboard.writeText(scriptCommand);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <Server className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">Cloud Infrastructure &amp; Servers</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              Multi-Server Architecture
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Centrally manage Android hosting nodes across Oracle Cloud Infrastructure (Always-Free Ampere A1 ARM64), Remote Docker hosts, and local Redroid daemons.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadServerData}
            disabled={loading}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition"
            title="Refresh server status"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={onOpenProviderModal}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md rounded-xl transition"
          >
            Configure Providers
          </button>
        </div>
      </div>

      {/* Turnkey Server Agent Pairing Tile */}
      <div className="p-5 bg-gradient-to-r from-slate-900 via-indigo-950/30 to-slate-900 border border-indigo-900/50 rounded-2xl shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-base">Secure Server Agent Pairing</h3>
              <p className="text-xs text-slate-400">
                1-command turnkey provisioning for Ubuntu / Debian ARM64 or x86_64 host servers
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">Agent Status:</span>
            <span className={`px-2 py-0.5 rounded-full font-bold ${agentStatus?.connected ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
              {agentStatus?.connected ? 'Agent Online (1 host)' : 'No Agent Connected'}
            </span>
          </div>
        </div>

        {/* Command Box */}
        <div className="flex items-center gap-2 p-3 bg-black/80 border border-slate-800 rounded-xl font-mono text-xs text-emerald-400 overflow-x-auto">
          <Terminal className="w-4 h-4 text-slate-500 shrink-0" />
          <span className="select-all flex-1 truncate">{scriptCommand}</span>
          <button
            onClick={copyScript}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs font-sans rounded-lg transition shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied!' : 'Copy Command'}
          </button>
        </div>

        <p className="text-[11px] text-slate-500">
          This script automatically installs Docker, loads kernel Binder IPC modules (`binder_linux` or `binderfs`), pulls the Redroid Android image, and establishes an authenticated outbound WebSocket tunnel on port 3000. No inbound ports required!
        </p>
      </div>

      {/* Cloud Providers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Oracle Cloud ARM */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-orange-600/20 text-orange-400 flex items-center justify-center font-black text-xs">
                  OCI
                </div>
                <div>
                  <h4 className="font-bold text-white text-sm">Oracle Cloud ARM</h4>
                  <p className="text-[10px] text-slate-500">Always-Free Tier</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400">
                Turnkey
              </span>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Instance Shape:</span>
                <span className="font-semibold text-white">VM.Standard.A1.Flex</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Hardware Architecture:</span>
                <span className="font-semibold text-white">Ampere Altra ARM64</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Free Allocation:</span>
                <span className="font-semibold text-emerald-400">4 OCPUs · 24 GB RAM</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Redroid Image:</span>
                <span className="font-mono text-slate-300">redroid:13.0.0-arm64</span>
              </div>
            </div>
          </div>

          <button
            onClick={onOpenProviderModal}
            className="mt-5 w-full py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition"
          >
            Configure Oracle Credentials
          </button>
        </div>

        {/* Remote Docker Host */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center font-black text-xs">
                  DOC
                </div>
                <div>
                  <h4 className="font-bold text-white text-sm">Remote Docker (TLS)</h4>
                  <p className="text-[10px] text-slate-500">Dedicated Linux VPS</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-400">
                TLS Port 2376
              </span>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Host Endpoint:</span>
                <span className="font-mono text-slate-300">https://vps:2376</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>TLS Mutual Auth:</span>
                <span className="font-semibold text-emerald-400">Enforced (Client Cert)</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Input Validation:</span>
                <span className="font-semibold text-emerald-400">Strict IP/Domain Check</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Container Isolation:</span>
                <span className="font-semibold text-white">Privileged Bridge</span>
              </div>
            </div>
          </div>

          <button
            onClick={onOpenProviderModal}
            className="mt-5 w-full py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition"
          >
            Configure Docker TLS
          </button>
        </div>

        {/* Remote ADB Connection */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-600/20 text-emerald-400 flex items-center justify-center font-black text-xs">
                  ADB
                </div>
                <div>
                  <h4 className="font-bold text-white text-sm">Remote ADB Direct</h4>
                  <p className="text-[10px] text-slate-500">Direct Port 5555</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                Connection Only
              </span>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Role:</span>
                <span className="font-semibold text-white">Attach Running Instance</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Target Port:</span>
                <span className="font-mono text-slate-300">5555 (Standard ADB)</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Category:</span>
                <span className="font-semibold text-slate-300">connection_only</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Shell Execution:</span>
                <span className="font-semibold text-emerald-400">Direct exec-out</span>
              </div>
            </div>
          </div>

          <button
            onClick={onOpenInfrastructureModal}
            className="mt-5 w-full py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition"
          >
            Manage ADB Connect
          </button>
        </div>

        {/* Local Redroid Container */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-purple-600/20 text-purple-400 flex items-center justify-center font-black text-xs">
                  LCL
                </div>
                <div>
                  <h4 className="font-bold text-white text-sm">Local Redroid Host</h4>
                  <p className="text-[10px] text-slate-500">Daemon on 127.0.0.1</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-400">
                Local Socket
              </span>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Socket:</span>
                <span className="font-mono text-slate-300">/var/run/docker.sock</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>ADB Daemon:</span>
                <span className="font-mono text-emerald-400">127.0.0.1:5037</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Auto-Startup:</span>
                <span className="font-semibold text-white">1-Click Zero-Command</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Persistence:</span>
                <span className="font-semibold text-white">/var/data Volume</span>
              </div>
            </div>
          </div>

          <button
            onClick={onOpenProviderModal}
            className="mt-5 w-full py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition"
          >
            Inspect Local Daemon
          </button>
        </div>
      </div>
    </div>
  );
};
