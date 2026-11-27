/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Activity,
  X,
  RefreshCw,
  Server,
  Cpu,
  Tv,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  ArrowRight,
  ShieldAlert,
} from 'lucide-react';
import { deviceService } from '../services/deviceService';
import { ReconnectDiagnosticResult } from '../types/android';
import { ConfigValidator } from '../utils/configValidation';

interface ReconnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenWizard?: () => void;
  onOpenProviderManager?: () => void;
}

export const ReconnectModal: React.FC<ReconnectModalProps> = ({
  isOpen,
  onClose,
  onOpenWizard,
  onOpenProviderManager,
}) => {

  const [loading, setLoading] = useState(false);
  const [diagnostics, setDiagnostics] = useState<ReconnectDiagnosticResult | null>(null);
  const [cloudHostInput, setCloudHostInput] = useState('');
  const [savingHost, setSavingHost] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const runReconnectAndDiagnostic = async () => {
    setLoading(true);
    setActionMessage(null);
    try {
      const res = await deviceService.reconnectInstance();
      setDiagnostics(res);
      if (res?.hostingProvider.targetHost) {
        setCloudHostInput(res.hostingProvider.targetHost);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      runReconnectAndDiagnostic();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveHost = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cloudHostInput.trim();
    if (!clean) return;

    const validation = ConfigValidator.validateHost(clean);
    if (!validation.valid) {
      setActionMessage(validation.error || 'Please enter a valid host IP or domain (e.g., 123.45.67.89:5555)');
      return;
    }

    setSavingHost(true);
    setActionMessage(null);
    try {
      const res = await deviceService.configureCloudHost(clean);
      setDiagnostics(res);
      if (res?.overallSuccess) {
        setActionMessage('Successfully connected to Android cloud host!');
        setTimeout(() => {
          onClose();
        }, 1500);
      } else {
        setActionMessage(res?.lastError || 'Configured host, but Android instance could not be reached yet.');
      }
    } catch (err: unknown) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to configure host.');
    } finally {
      setSavingHost(false);
    }
  };

  const getResultBadge = () => {
    if (loading) {
      return (
        <span className="px-2.5 py-1 rounded-full bg-indigo-950 text-indigo-300 border border-indigo-800 text-xs font-mono flex items-center gap-1.5 animate-pulse">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
          Probing Android Runtime...
        </span>
      );
    }
    if (!diagnostics) return null;

    switch (diagnostics.reconnectResult) {
      case 'CONNECTED':
        return (
          <span className="px-2.5 py-1 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800 text-xs font-mono flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            ONLINE — ANDROID READY
          </span>
        );
      case 'BOOTING':
        return (
          <span className="px-2.5 py-1 rounded-full bg-amber-950 text-amber-300 border border-amber-800 text-xs font-mono flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
            BOOTING (sys.boot_completed = 0)
          </span>
        );
      case 'NO_PROVIDER_CONFIGURED':
        return (
          <span className="px-2.5 py-1 rounded-full bg-red-950 text-red-300 border border-red-800 text-xs font-mono flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
            NO HOSTING PROVIDER CONFIGURED
          </span>
        );
      case 'HOST_UNREACHABLE':
        return (
          <span className="px-2.5 py-1 rounded-full bg-red-950 text-red-300 border border-red-800 text-xs font-mono flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-red-400" />
            HOST UNREACHABLE (Port 5555)
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700 text-xs font-mono">
            STANDBY
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 select-none animate-in fade-in">
      <div className="w-full max-w-2xl rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white tracking-tight">
                Check & Reconnect Instance
              </h2>
              <p className="text-[11px] text-slate-400">
                Full 6-layer Android runtime diagnostics & automated reconciliation
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
          {/* Top Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-950 border border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Runtime Status:</span>
              {getResultBadge()}
            </div>
            <button
              onClick={runReconnectAndDiagnostic}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-indigo-300 flex items-center gap-1.5 transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Re-check & Connect</span>
            </button>
          </div>

          {/* 6-Layer Diagnostic Matrix */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 1. Hosting Provider Status */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-indigo-400" />
                  1. Hosting Provider
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    diagnostics?.hostingProvider.configured
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                      : 'bg-red-950 text-red-400 border border-red-800'
                  }`}
                >
                  {diagnostics?.hostingProvider.configured ? 'CONFIGURED' : 'MISSING'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {diagnostics?.hostingProvider.details || 'Checking provider configuration...'}
              </p>
            </div>

            {/* 2. Container / VM Status */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                  2. Container / VM Status
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    diagnostics?.containerStatus.status === 'RUNNING'
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                      : 'bg-slate-850 text-slate-400 border border-slate-700'
                  }`}
                >
                  {diagnostics?.containerStatus.status || 'UNKNOWN'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {diagnostics?.containerStatus.details || 'Inspecting container state...'}
              </p>
            </div>

            {/* 3. Android Boot Status */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400" />
                  3. sys.boot_completed
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    diagnostics?.bootStatus.sysBootCompleted
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                      : 'bg-slate-850 text-slate-400 border border-slate-700'
                  }`}
                >
                  {diagnostics?.bootStatus.sysBootCompleted ? '1 (BOOTED)' : '0 (OFFLINE)'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {diagnostics?.bootStatus.details || 'Querying Android OS properties...'}
              </p>
            </div>

            {/* 4. ADB Connection Status */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-indigo-400" />
                  4. ADB Socket (Port 5555)
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    diagnostics?.adbStatus.connected
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                      : 'bg-red-950 text-red-400 border border-red-800'
                  }`}
                >
                  {diagnostics?.adbStatus.state.toUpperCase() || 'DISCONNECTED'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {diagnostics?.adbStatus.details || 'Probing ADB transport socket...'}
              </p>
            </div>

            {/* 5. Screen Stream Status */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5 text-indigo-400" />
                  5. Screen Streamer
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    diagnostics?.streamStatus.active
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                      : 'bg-slate-850 text-slate-400 border border-slate-700'
                  }`}
                >
                  {diagnostics?.streamStatus.active ? 'ACTIVE (30 FPS)' : 'STANDBY'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {diagnostics?.streamStatus.details || 'Framebuffer capture idle...'}
              </p>
            </div>

            {/* 6. Environment Sandbox Constraint */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                  6. Sandbox Constraints
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950 text-amber-400 border border-amber-800">
                  gVisor Container
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-400 space-y-0.5">
                <div>/dev/kvm: <span className="text-red-400">Absent</span></div>
                <div>/dev/binder: <span className="text-red-400">Absent</span></div>
                <div>Docker daemon: <span className="text-amber-400">External only</span></div>
              </div>
            </div>
          </div>

          {/* Error Banner if any */}
          {diagnostics?.lastError && (
            <div className="p-3.5 rounded-2xl bg-red-950/40 border border-red-800/60 text-xs text-red-300 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-red-200">Diagnosis: </span>
                {diagnostics.lastError}
              </div>
            </div>
          )}

          {actionMessage && (
            <div className="p-3.5 rounded-2xl bg-indigo-950/60 border border-indigo-700/60 text-xs text-indigo-300 flex items-start gap-2">
              <Activity className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <span>{actionMessage}</span>
            </div>
          )}

          {/* Automated 1-Click Cloud Provider Setup (Zero Terminal / Termux Needed) */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                  Automated Cloud Phone Setup
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Connect your Redroid VPS or cloud instance directly. No Termux or shell commands needed.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {onOpenProviderManager && (
                  <button
                    onClick={() => {
                      onClose();
                      onOpenProviderManager();
                    }}
                    className="text-[11px] text-emerald-400 hover:text-emerald-300 font-semibold underline flex items-center gap-1"
                  >
                    <span>Provider Architecture (Docker / Genymotion)</span>
                  </button>
                )}
                {onOpenWizard && (
                  <button
                    onClick={() => {
                      onClose();
                      onOpenWizard();
                    }}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 underline"
                  >
                    Host Agent Wizard
                  </button>
                )}
              </div>
            </div>


            <form onSubmit={handleSaveHost} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={cloudHostInput}
                onChange={(e) => setCloudHostInput(e.target.value)}
                placeholder="External Host IP:Port (e.g., 123.45.67.89:5555)"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
              />
              <button
                type="submit"
                disabled={savingHost || !cloudHostInput.trim()}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-all shadow-lg active:scale-98"
              >
                {savingHost ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Connecting...</span>
                  </>
                ) : (
                  <>
                    <span>Connect Cloud Host</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <div className="text-[11px] text-slate-500">
            FREE VIRTUAL MASTER • Production Verification Engine
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
