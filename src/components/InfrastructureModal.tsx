/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  X,
  Server,
  ShieldCheck,
  Link2,
  Copy,
  Check,
  KeyRound,
  ShieldAlert,
  Code,
  Download,
  Activity,
  Smartphone,
  RefreshCw,
  Info,
} from 'lucide-react';
import { deviceService } from '../services/deviceService';
import { ScriptInspectModal } from './ScriptInspectModal';
import { PipelineTestModal } from './PipelineTestModal';

interface InfrastructureModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceOnline: boolean;
  deviceId: string | null;
  onOpenWizard?: () => void;
}

export const InfrastructureModal: React.FC<InfrastructureModalProps> = ({
  isOpen,
  onClose,
  deviceOnline,
  deviceId,
  onOpenWizard,
}) => {
  const [activeTab, setActiveTab] = useState<'agent' | 'direct_adb' | 'cloud'>('agent');
  const [connectHost, setConnectHost] = useState('');
  const [connectPort, setConnectPort] = useState('5555');
  const [commandCopied, setCommandCopied] = useState(false);
  const [scriptInspectOpen, setScriptInspectOpen] = useState(false);
  const [pipelineTestOpen, setPipelineTestOpen] = useState(false);

  const pairingToken = deviceService.getPairingToken();
  const tokenExpiresAt = deviceService.getTokenExpiresAt();
  const webControllerUrl = deviceService.getWebControllerUrl();
  const isAgentConnected = deviceService.isAgentConnected();
  const { isConnecting, error: connectionError } = deviceService.getConnectingStatus();

  if (!isOpen) return null;

  const quickCommand = `curl -fsSL ${webControllerUrl || window.location.origin}/install-agent.sh | sudo bash`;

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(quickCommand);
      setCommandCopied(true);
      setTimeout(() => setCommandCopied(false), 2000);
    } catch {}
  };

  const handleRegenerateToken = async () => {
    await deviceService.regenerateToken();
  };

  const handleRevokeAgent = async () => {
    if (confirm('Revoke and disconnect the current external agent?')) {
      await deviceService.revokeAgent();
    }
  };

  const handleConnectDirectAdb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectHost) return;
    await deviceService.connectTarget(connectHost, connectPort);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md animate-fade-in">
      <div className="relative w-full max-w-xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-950/80 border border-indigo-700/50 text-indigo-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white tracking-tight">
                Infrastructure & Host Runtime
              </h2>
              <p className="text-[11px] text-slate-400">
                Advanced settings for external Linux Redroid and cloud instances
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-5 pt-3 flex gap-2 border-b border-slate-800/60 bg-slate-950/30">
          <button
            onClick={() => setActiveTab('agent')}
            className={`pb-2.5 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'agent'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Outbound Agent
          </button>
          <button
            onClick={() => setActiveTab('direct_adb')}
            className={`pb-2.5 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'direct_adb'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            Direct ADB (5555)
          </button>
          <button
            onClick={() => setActiveTab('cloud')}
            className={`pb-2.5 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'cloud'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            Cloud Managed
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs">
          {activeTab === 'agent' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">Outbound Agent Status:</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                      isAgentConnected
                        ? 'bg-emerald-950/80 text-emerald-400 border-emerald-800/60'
                        : 'bg-slate-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    {isAgentConnected ? 'AGENT CONNECTED' : 'AWAITING CONNECTION'}
                  </span>
                </div>

                <p className="text-slate-300 leading-relaxed text-[11px]">
                  Zero inbound firewall ports required. Run this 1-line command on your external Linux VPS or PC (Ubuntu 22.04/24.04 recommended):
                </p>

                <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between gap-2">
                  <span className="break-all select-all">{quickCommand}</span>
                  <button
                    onClick={handleCopyCommand}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    {commandCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {commandCopied ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <button
                    onClick={() => setScriptInspectOpen(true)}
                    className="text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1"
                  >
                    <Code className="w-3.5 h-3.5" />
                    <span>Inspect Script Plaintext</span>
                  </button>

                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleRegenerateToken}
                      className="text-slate-400 hover:text-white flex items-center gap-1"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>Rotate Token</span>
                    </button>
                    {isAgentConnected && (
                      <button
                        onClick={handleRevokeAgent}
                        className="text-red-400 hover:text-red-300 flex items-center gap-1"
                      >
                        <ShieldAlert className="w-3 h-3" />
                        <span>Revoke</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Mobile Setup Guide shortcut */}
              {onOpenWizard && (
                <div className="flex items-center justify-between p-3 rounded-2xl bg-indigo-950/30 border border-indigo-800/40">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-indigo-400" />
                    <span className="text-slate-300 text-[11px]">13-step mobile setup guide for smartphone users:</span>
                  </div>
                  <button
                    onClick={onOpenWizard}
                    className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold"
                  >
                    Open Wizard
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'direct_adb' && (
            <form onSubmit={handleConnectDirectAdb} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <span className="font-semibold text-white block">Manual ADB IP Connection</span>
                <p className="text-slate-400 text-[11px]">
                  Connect directly to an external Android device or Redroid host with port 5555 open.
                </p>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="block text-[10px] text-slate-400 mb-1">Host IP or Domain</label>
                    <input
                      type="text"
                      value={connectHost}
                      onChange={(e) => setConnectHost(e.target.value)}
                      placeholder="e.g. 192.168.1.100 or vps.domain.com"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Port</label>
                    <input
                      type="text"
                      value={connectPort}
                      onChange={(e) => setConnectPort(e.target.value)}
                      placeholder="5555"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {connectionError && (
                  <p className="text-xs text-red-400 bg-red-950/60 p-2 rounded-xl border border-red-800/40">
                    {connectionError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isConnecting || !connectHost}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md"
                >
                  {isConnecting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Connecting...</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Connect ADB Target</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'cloud' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="font-semibold text-white block">Managed Cloud Provider</span>
                <p className="text-slate-400 text-[11px] leading-relaxed">
                  Automatic hosting dynamically spins up or re-attaches your virtual Android container instance. Configure <code className="text-indigo-400">REDROID_HOST</code> in environment variables for zero-touch cloud pairing.
                </p>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-[11px] space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Configured Cloud Target:</span>
                    <span className="text-slate-200 font-mono">None (Default Standby)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Sandbox Isolation:</span>
                    <span className="text-amber-400">Active (gVisor)</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Quick Tools Row */}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              onClick={() => setPipelineTestOpen(true)}
              className="p-3 rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-700 flex items-center gap-2.5 text-left group transition-all"
            >
              <Activity className="w-4 h-4 text-indigo-400 group-hover:scale-110 transition-transform" />
              <div>
                <span className="block text-xs font-semibold text-white">Pipeline Test</span>
                <span className="text-[10px] text-slate-400">Verify 8 subsystem stages</span>
              </div>
            </button>

            <a
              href="/api/download/runner-zip"
              className="p-3 rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-700 flex items-center gap-2.5 text-left group transition-all"
            >
              <Download className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition-transform" />
              <div>
                <span className="block text-xs font-semibold text-white">Runner ZIP</span>
                <span className="text-[10px] text-slate-400">Download Linux scripts</span>
              </div>
            </a>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between text-[11px] text-slate-400">
          <span>Session: {deviceService.getSessionId()}</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>

      {/* Sub-modals */}
      <ScriptInspectModal
        isOpen={scriptInspectOpen}
        onClose={() => setScriptInspectOpen(false)}
      />

      <PipelineTestModal
        isOpen={pipelineTestOpen}
        onClose={() => setPipelineTestOpen(false)}
      />
    </div>
  );
};
