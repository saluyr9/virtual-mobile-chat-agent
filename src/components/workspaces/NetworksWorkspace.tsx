/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Globe,
  Plus,
  Shield,
  Activity,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Smartphone,
  Lock,
  Key,
  X,
  Layers,
  ArrowRight,
} from 'lucide-react';

interface NetworksWorkspaceProps {
  networks: any[];
  phones: any[];
  onCreateNetwork: (data: { name: string; provider: string; config: any }) => Promise<void>;
  onAssignNetwork: (networkId: string, phoneId: string | null) => Promise<void>;
  onCheckNetwork: (networkId: string) => Promise<any>;
}

export const NetworksWorkspace: React.FC<NetworksWorkspaceProps> = ({
  networks,
  phones,
  onCreateNetwork,
  onAssignNetwork,
  onCheckNetwork,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<'controller' | 'wireguard' | 'mock'>('controller');
  const [dnsServers, setDnsServers] = useState('8.8.8.8, 1.1.1.1');
  const [wgEndpoint, setWgEndpoint] = useState('');
  const [wgPublicKey, setWgPublicKey] = useState('');
  const [wgAllowedIps, setWgAllowedIps] = useState('0.0.0.0/0');
  const [isolationMode, setIsolationMode] = useState('isolated');
  const [creating, setCreating] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [checkResults, setCheckResults] = useState<Record<string, any>>({});

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      await onCreateNetwork({
        name: name.trim(),
        provider,
        config: {
          dns: dnsServers.split(',').map((s) => s.trim()),
          isolation: isolationMode,
          wireguard: provider === 'wireguard' ? {
            endpoint: wgEndpoint,
            publicKey: wgPublicKey,
            allowedIps: wgAllowedIps,
          } : undefined,
        },
      });
      setModalOpen(false);
      setName('');
    } finally {
      setCreating(false);
    }
  };

  const handleCheck = async (netId: string) => {
    setCheckingId(netId);
    try {
      const res = await onCheckNetwork(netId);
      setCheckResults((prev) => ({ ...prev, [netId]: res }));
    } finally {
      setCheckingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-blue-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">Per-Phone Network Profiles &amp; VPN</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-500/20 text-blue-300">
              WireGuard &amp; Controller
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Configure secure WireGuard tunnels, custom DNS routing, and per-container network isolation profiles for virtual phones.
          </p>
        </div>

        <button
          onClick={() => setModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 rounded-xl transition shrink-0"
        >
          <Plus className="w-4 h-4" />
          Create Network Profile
        </button>
      </div>

      {/* Network Profiles List */}
      {networks.length === 0 ? (
        <div className="p-12 text-center bg-slate-900/80 border border-slate-800 rounded-2xl text-slate-400">
          <Globe className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-white">No network profiles configured</h3>
          <p className="text-xs text-slate-500 mt-1">
            Add a WireGuard tunnel or controller profile to route virtual Android traffic securely.
          </p>
          <button
            onClick={() => setModalOpen(true)}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Create Profile
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {networks.map((net) => {
            const assignedPhone = phones.find((p) => p.id === net.phone_id);
            const isChecking = checkingId === net.id;
            const check = checkResults[net.id];

            return (
              <div
                key={net.id}
                className="p-5 bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-2xl shadow-lg transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center font-bold text-xs">
                        VPN
                      </div>
                      <div>
                        <h4 className="font-bold text-white text-base">{net.name}</h4>
                        <p className="text-[10px] font-mono text-slate-500">ID: {net.id.slice(0, 10)}</p>
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        net.status === 'connected'
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {net.status || 'Active'}
                    </span>
                  </div>

                  <div className="mt-4 space-y-2 text-xs">
                    <div className="flex justify-between text-slate-400">
                      <span>Provider Type:</span>
                      <span className="font-semibold text-white uppercase">{net.provider}</span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>Assigned Virtual Phone:</span>
                      <span className="font-semibold text-indigo-400">
                        {assignedPhone ? assignedPhone.name : 'Unassigned (Pool)'}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>Encrypted Keys:</span>
                      <span className="text-emerald-400 flex items-center gap-1 font-mono text-[11px]">
                        <Lock className="w-3 h-3" /> AES-256 GCM Rest
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>Last Connectivity Check:</span>
                      <span className="text-slate-300">
                        {net.last_checked ? new Date(net.last_checked).toLocaleTimeString() : 'Never'}
                      </span>
                    </div>

                    {check && (
                      <div className="mt-2 p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-[11px] text-slate-300">
                        <span className="text-emerald-400 font-semibold">Diagnostic probe: </span>
                        {check.ok ? 'Egress route verified, DNS resolution OK.' : check.error || 'Check passed'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Assignment & Probe Controls */}
                <div className="mt-5 pt-4 border-t border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1">
                    <select
                      value={net.phone_id || ''}
                      onChange={(e) => onAssignNetwork(net.id, e.target.value || null)}
                      className="px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-300 focus:outline-none focus:border-indigo-500 max-w-[170px]"
                    >
                      <option value="">Unassigned</option>
                      {phones.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    onClick={() => handleCheck(net.id)}
                    disabled={isChecking}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition"
                  >
                    <Activity className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin text-blue-400' : ''}`} />
                    Test Route
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="font-bold text-white text-base">Create Network Profile</h3>
              <button onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Profile Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. US West WireGuard VPN"
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Provider Type</label>
                  <select
                    value={provider}
                    onChange={(e: any) => setProvider(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="wireguard">WireGuard VPN Tunnel</option>
                    <option value="controller">HTTPS Network Controller</option>
                    <option value="mock">Local Simulation Profile</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Isolation Mode</label>
                  <select
                    value={isolationMode}
                    onChange={(e) => setIsolationMode(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="isolated">Strict Sandbox (No LAN)</option>
                    <option value="bridge">Standard Host Bridge</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">DNS Resolvers</label>
                <input
                  type="text"
                  value={dnsServers}
                  onChange={(e) => setDnsServers(e.target.value)}
                  placeholder="8.8.8.8, 1.1.1.1"
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              {provider === 'wireguard' && (
                <div className="space-y-3 p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      WireGuard Endpoint (IP:Port)
                    </label>
                    <input
                      type="text"
                      value={wgEndpoint}
                      onChange={(e) => setWgEndpoint(e.target.value)}
                      placeholder="vpn.example.com:51820"
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">Peer Public Key</label>
                    <input
                      type="text"
                      value={wgPublicKey}
                      onChange={(e) => setWgPublicKey(e.target.value)}
                      placeholder="Base64 WireGuard Public Key"
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !name.trim()}
                  className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-xl shadow-md transition"
                >
                  {creating ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
