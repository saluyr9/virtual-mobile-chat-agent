/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Settings,
  Shield,
  Key,
  Lock,
  User,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Server,
  Globe,
  Database,
} from 'lucide-react';

interface SettingsWorkspaceProps {
  pairingToken: string;
  onRegenerateToken: () => Promise<void>;
  onSignOut: () => void;
}

export const SettingsWorkspace: React.FC<SettingsWorkspaceProps> = ({
  pairingToken,
  onRegenerateToken,
  onSignOut,
}) => {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState<string | null>(null);
  const [tokenWorking, setTokenWorking] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword) return;
    try {
      const res = await fetch('/api/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old: oldPassword, new: newPassword }),
      });
      const data = await res.json();
      if (res.ok) {
        setPasswordStatus('Password updated successfully. Other sessions revoked.');
        setOldPassword('');
        setNewPassword('');
      } else {
        setPasswordStatus(`Error: ${data.error}`);
      }
    } catch (err: any) {
      setPasswordStatus(`Error: ${err.message}`);
    }
  };

  const handleRegenerate = async () => {
    setTokenWorking(true);
    try {
      await onRegenerateToken();
    } finally {
      setTokenWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">System Settings &amp; Security</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-500/20 text-indigo-300">
              Platform Configuration
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Manage authentication, role permissions, server pairing secrets, and encrypted storage credentials.
          </p>
        </div>

        <button
          onClick={onSignOut}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-rose-300 bg-rose-950/60 hover:bg-rose-900 border border-rose-800 rounded-xl transition shrink-0"
        >
          <LogOut className="w-4 h-4" />
          Sign Out of Hub
        </button>
      </div>

      {/* Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Server Agent Pairing Token */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-4">
          <div className="flex items-center gap-2.5">
            <Key className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="font-bold text-white text-base">Server Agent Pairing Token</h3>
              <p className="text-xs text-slate-400">Outbound WebSocket agent authorization</p>
            </div>
          </div>

          <div className="p-3 bg-black/80 border border-slate-800 rounded-xl font-mono text-xs text-emerald-400 break-all select-all">
            {pairingToken}
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-[11px] text-slate-500">6-hour rolling TTL</span>
            <button
              onClick={handleRegenerate}
              disabled={tokenWorking}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${tokenWorking ? 'animate-spin' : ''}`} />
              Regenerate Token
            </button>
          </div>
        </div>

        {/* Change Admin Password */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-4">
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="font-bold text-white text-base">Account Credentials</h3>
              <p className="text-xs text-slate-400">Change password &amp; invalidate active tokens</p>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Current Password</label>
              <input
                type="password"
                required
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">New Password (min 10 chars)</label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            {passwordStatus && (
              <p className="text-xs text-emerald-400 font-medium">{passwordStatus}</p>
            )}

            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition"
            >
              Update Password &amp; Revoke Sessions
            </button>
          </form>
        </div>

        {/* Security Matrix */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-3">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="font-bold text-white text-base">Security Hardening Standards</h3>
              <p className="text-xs text-slate-400">Production environment verification</p>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span>Token Encryption:</span>
              <span className="text-emerald-400 font-semibold font-mono">AES-256 GCM (HUB_SECRET_KEY)</span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Input Sanitation:</span>
              <span className="text-emerald-400 font-semibold">Strict IP/Domain Validator</span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Rate Limiting:</span>
              <span className="text-emerald-400 font-semibold">Enforced on all API routes</span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Public ADB Exposure:</span>
              <span className="text-emerald-400 font-semibold">Blocked (Tunnel Only)</span>
            </div>
          </div>
        </div>

        {/* Database & Retention */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="font-bold text-white text-base">Storage &amp; Retention Rules</h3>
              <p className="text-xs text-slate-400">SQLite WAL &amp; PostgreSQL compatibility</p>
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-300">
            <div className="flex items-center justify-between">
              <span>Log Retention:</span>
              <span className="font-semibold text-white">30 Days</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Audit Log Retention:</span>
              <span className="font-semibold text-white">365 Days</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Durable Task Queues:</span>
              <span className="text-emerald-400 font-semibold">Survives Worker Restarts</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Scale Target:</span>
              <span className="font-semibold text-indigo-300">1,000 Android Devices</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
