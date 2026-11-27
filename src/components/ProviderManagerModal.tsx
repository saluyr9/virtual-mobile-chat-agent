/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Server,
  X,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ExternalLink,
  ShieldCheck,
  Cpu,
  Layers,
  Zap,
  Info,
  DollarSign,
  ArrowRight,
} from 'lucide-react';
import { deviceService } from '../services/deviceService';
import { ConfigValidator } from '../utils/configValidation';

interface ProviderManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAutoStartSuccess?: () => void;
}

export const ProviderManagerModal: React.FC<ProviderManagerModalProps> = ({
  isOpen,
  onClose,
  onAutoStartSuccess,
}) => {
  const [providers, setProviders] = useState<any[]>([]);
  const [activeProviderId, setActiveProviderId] = useState<string>('docker_remote');
  const [selectedProvider, setSelectedProvider] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [testResult, setTestResult] = useState<any | null>(null);
  const [testing, setTesting] = useState(false);
  const [autoStarting, setAutoStarting] = useState(false);
  const [autoStartLogs, setAutoStartLogs] = useState<Array<{ percent: number; message: string; step: string }>>([]);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  // Form states
  const [endpointUrl, setEndpointUrl] = useState('');
  const [host, setHost] = useState('');
  const [adbPort, setAdbPort] = useState(5555);
  const [apiToken, setApiToken] = useState('');
  const [recipeUuid, setRecipeUuid] = useState('c046e7f1-7fb1-432a-bc91-3e4b77dbf170');

  // Oracle Cloud specific form states
  const [oracleMode, setOracleMode] = useState<'host' | 'oci_api'>('host');
  const [tenancyOcid, setTenancyOcid] = useState('');
  const [userOcid, setUserOcid] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [region, setRegion] = useState('us-ashburn-1');
  const [compartmentOcid, setCompartmentOcid] = useState('');
  const [copiedSetupScript, setCopiedSetupScript] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const list = await deviceService.fetchProviders();
      setProviders(list);

      const active = list.find((p: any) => p.isActive) || list[0];
      if (active) {
        setActiveProviderId(active.id);
        setSelectedProvider(active);
        populateForm(active);
      }
    } finally {
      setLoading(false);
    }
  };

  const populateForm = (p: any) => {
    const cfg = p.config || {};
    setEndpointUrl(cfg.endpointUrl || '');
    setHost(cfg.host || '');
    setAdbPort(cfg.adbPort || 5555);
    setApiToken(cfg.apiToken || '');
    setRecipeUuid(cfg.recipeUuid || 'c046e7f1-7fb1-432a-bc91-3e4b77dbf170');

    // OCI specific
    setTenancyOcid(cfg.tenancyOcid || '');
    setUserOcid(cfg.userOcid || '');
    setFingerprint(cfg.fingerprint || '');
    setPrivateKey(cfg.privateKey || '');
    setRegion(cfg.region || 'us-ashburn-1');
    setCompartmentOcid(cfg.compartmentOcid || '');
    setOracleMode(cfg.authMethod === 'oci_api' ? 'oci_api' : 'host');

    setTestResult(null);
    setSaveStatus(null);
  };

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectProvider = (p: any) => {
    setSelectedProvider(p);
    populateForm(p);
  };

  const handleSaveAndActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProvider) return;

    // Validate Host if provided
    if (host.trim()) {
      const vHost = ConfigValidator.validateHost(host.trim());
      if (!vHost.valid) {
        setSaveStatus(`Invalid Host: ${vHost.error}`);
        return;
      }
    }

    // Validate Docker Endpoint if provided
    if (endpointUrl.trim()) {
      const vEndpoint = ConfigValidator.validateDockerEndpoint(endpointUrl.trim());
      if (!vEndpoint.valid) {
        setSaveStatus(`Invalid Docker Endpoint: ${vEndpoint.error}`);
        return;
      }
    }

    setLoading(true);
    setSaveStatus(null);
    try {
      // 1. Configure provider
      const configPayload: any = {
        endpointUrl: endpointUrl.trim(),
        host: host.trim(),
        adbPort: Number(adbPort) || 5555,
        apiToken: apiToken.trim(),
        recipeUuid: recipeUuid.trim(),
        tenancyOcid: tenancyOcid.trim(),
        userOcid: userOcid.trim(),
        fingerprint: fingerprint.trim(),
        privateKey: privateKey.trim(),
        region: region.trim(),
        compartmentOcid: compartmentOcid.trim(),
        authMethod: selectedProvider.id === 'oracle_cloud' ? (oracleMode === 'oci_api' ? 'oci_api' : 'docker_token') : undefined,
      };
      await deviceService.configureProvider(selectedProvider.id, configPayload);

      // 2. Set as active
      await deviceService.selectActiveProvider(selectedProvider.id);
      setActiveProviderId(selectedProvider.id);
      setSaveStatus('Provider configuration saved and set as active!');

      // Reload providers
      const updated = await deviceService.fetchProviders();
      setProviders(updated);
      const active = updated.find((p: any) => p.id === selectedProvider.id);
      if (active) setSelectedProvider(active);
    } catch (err: unknown) {
      setSaveStatus(err instanceof Error ? err.message : 'Error saving provider');
    } finally {
      setLoading(false);
    }
  };

  const handleTestProvider = async () => {
    if (!selectedProvider) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await deviceService.testProvider(selectedProvider.id);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleTriggerAutoStart = async () => {
    setAutoStarting(true);
    setAutoStartLogs([]);
    try {
      const result = await deviceService.triggerAutoStartup();
      if (result.progressLogs) {
        setAutoStartLogs(result.progressLogs);
      }
      if (result.success) {
        setTimeout(() => {
          if (onAutoStartSuccess) onAutoStartSuccess();
          onClose();
        }, 1200);
      }
    } finally {
      setAutoStarting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 select-none animate-in fade-in">
      <div className="w-full max-w-4xl rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white tracking-tight">
                  Android Hosting Provider Architecture
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800 text-[10px] font-mono">
                  Verified APIs
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Programmatic container orchestration & automated startup (Zero Termux / SSH commands)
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

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Top Banner: Genuinely Free vs Paid Tier Audit */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-indigo-950/40 via-slate-900 to-slate-950 border border-indigo-800/40 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
              <Info className="w-4 h-4 text-indigo-400" />
              <span>Hosting Feasibility & Free-Tier Investigation (Audit Report)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-slate-300 leading-relaxed pt-1">
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Oracle Cloud Always-Free ARM (Permanent Free)</span>
                </div>
                <p className="text-slate-400">
                  Provides 4 ARM OCPUs, 24 GB RAM, 200 GB SSD forever. Runs native ARM Redroid (<code className="text-indigo-300">redroid/redroid:13.0.0-arm64</code>) without emulation overhead. Managed directly via Docker Remote REST API.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                <div className="font-semibold text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Cloud Run & Free e2-micro Limitations</span>
                </div>
                <p className="text-slate-400">
                  Shared gVisor containers lack <code className="text-amber-300">/dev/binder</code> and <code className="text-amber-300">/dev/kvm</code>. Standard microVMs (1GB RAM) cannot boot AOSP 13 (requires 3GB+). Real execution must run on an unconstrained Linux host.
                </p>
              </div>
            </div>
          </div>

          {/* Provider Selection Cards */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">
              Select Compatible Hosting Provider:
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {providers.map((p) => {
                const isSelected = selectedProvider?.id === p.id;
                const isActive = activeProviderId === p.id;

                return (
                  <div
                    key={p.id}
                    onClick={() => handleSelectProvider(p)}
                    className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-indigo-950/40 border-indigo-500 shadow-lg'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <Cpu className={`w-4 h-4 ${isSelected ? 'text-indigo-400' : 'text-slate-400'}`} />
                        <span className="text-xs font-bold text-white">{p.name}</span>
                      </div>
                      {isActive && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800 text-[9px] font-mono font-semibold">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2 leading-snug">
                      {p.description}
                    </p>

                    <div className="mt-3 pt-2.5 border-t border-slate-900 flex items-center justify-between text-[10px]">
                      <span className="text-slate-500">Tier:</span>
                      <span
                        className={`font-semibold ${
                          p.capabilities.isFreeTierAvailable ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {p.capabilities.isFreeTierAvailable ? '100% Free Option' : 'Paid / Usage'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Configuration Form for Selected Provider */}
          {selectedProvider && (
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-900 pb-3">
                <div>
                  <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                    {selectedProvider.name} Configuration
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {selectedProvider.capabilities.freeTierDetails}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTestProvider}
                    disabled={testing}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-indigo-300 font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                    <span>Test API</span>
                  </button>
                </div>
              </div>

              {testResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                    testResult.success
                      ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-300'
                      : 'bg-red-950/40 border-red-800/60 text-red-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {testResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                    )}
                    <span>
                      {testResult.success
                        ? `Connection verified! (${testResult.availability?.latencyMs}ms)`
                        : testResult.availability?.error || testResult.auth?.error || 'Connection failed'}
                    </span>
                  </div>
                </div>
              )}

              {saveStatus && (
                <div className="p-3 rounded-xl bg-indigo-950/40 border border-indigo-800/40 text-xs text-indigo-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-indigo-400" />
                  <span>{saveStatus}</span>
                </div>
              )}

              <form onSubmit={handleSaveAndActivate} className="space-y-4">
                {selectedProvider.id === 'oracle_cloud' && (
                  <div className="space-y-4">
                    {/* Oracle Mode Toggle */}
                    <div className="flex gap-2 p-1 rounded-xl bg-slate-900 border border-slate-800">
                      <button
                        type="button"
                        onClick={() => setOracleMode('host')}
                        className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all ${
                          oracleMode === 'host'
                            ? 'bg-indigo-600 text-white shadow'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Oracle ARM Host (1-Click Automated Setup)
                      </button>
                      <button
                        type="button"
                        onClick={() => setOracleMode('oci_api')}
                        className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all ${
                          oracleMode === 'oci_api'
                            ? 'bg-indigo-600 text-white shadow'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Direct OCI Compute API (Advanced)
                      </button>
                    </div>

                    {oracleMode === 'host' && (
                      <div className="space-y-3">
                        {/* 1-Click Automated Setup Box */}
                        <div className="p-3.5 rounded-2xl bg-indigo-950/40 border border-indigo-700/50 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-white flex items-center gap-1.5">
                              <Zap className="w-3.5 h-3.5 text-indigo-400" />
                              1-Command Automated Oracle ARM Setup
                            </span>
                            <span className="text-[10px] font-mono text-emerald-400 font-semibold">
                              ZERO INBOUND DOCKER PORTS
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            Run this command on your Oracle Cloud Always-Free ARM Ubuntu instance (SSH / Web Console). It configures kernel binder, runs Redroid ARM64, and auto-pairs with this applet:
                          </p>
                          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between gap-2">
                            <span className="truncate select-all">
                              curl -fsSL {typeof window !== 'undefined' ? window.location.origin : ''}/api/providers/setup-script | sudo bash
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const cmd = `curl -fsSL ${window.location.origin}/api/providers/setup-script | sudo bash`;
                                navigator.clipboard.writeText(cmd);
                                setCopiedSetupScript(true);
                                setTimeout(() => setCopiedSetupScript(false), 2000);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold flex items-center gap-1 shrink-0 transition-colors"
                            >
                              {copiedSetupScript ? <CheckCircle2 className="w-3 h-3 text-emerald-300" /> : <Zap className="w-3 h-3" />}
                              <span>{copiedSetupScript ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>

                        {/* Or Manual Parameters */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Oracle Host IP or Domain:
                            </label>
                            <input
                              type="text"
                              value={host}
                              onChange={(e) => setHost(e.target.value)}
                              placeholder="e.g. 129.151.x.x (Oracle Cloud Public IP)"
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              ADB Port:
                            </label>
                            <input
                              type="number"
                              value={adbPort}
                              onChange={(e) => setAdbPort(Number(e.target.value))}
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Docker API URL (Optional):
                            </label>
                            <input
                              type="text"
                              value={endpointUrl}
                              onChange={(e) => setEndpointUrl(e.target.value)}
                              placeholder="https://129.151.x.x:2376 (TLS only)"
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {oracleMode === 'oci_api' && (
                      <div className="space-y-3">
                        <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/40 text-[11px] text-amber-300">
                          <strong>OCI Credentials Requirement:</strong> Get your API credentials from Oracle Cloud Console &rarr; Profile &rarr; User Settings &rarr; API Keys &rarr; Add API Key.
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Tenancy OCID:
                            </label>
                            <input
                              type="text"
                              value={tenancyOcid}
                              onChange={(e) => setTenancyOcid(e.target.value)}
                              placeholder="ocid1.tenancy.oc1..aaaa..."
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              User OCID:
                            </label>
                            <input
                              type="text"
                              value={userOcid}
                              onChange={(e) => setUserOcid(e.target.value)}
                              placeholder="ocid1.user.oc1..aaaa..."
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Key Fingerprint:
                            </label>
                            <input
                              type="text"
                              value={fingerprint}
                              onChange={(e) => setFingerprint(e.target.value)}
                              placeholder="20:3b:97:13:..."
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              OCI Region:
                            </label>
                            <input
                              type="text"
                              value={region}
                              onChange={(e) => setRegion(e.target.value)}
                              placeholder="us-ashburn-1, eu-frankfurt-1..."
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Compartment OCID:
                            </label>
                            <input
                              type="text"
                              value={compartmentOcid}
                              onChange={(e) => setCompartmentOcid(e.target.value)}
                              placeholder="ocid1.compartment.oc1.. (Optional, defaults to tenancy)"
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              RSA Private Key (PEM):
                            </label>
                            <textarea
                              value={privateKey}
                              onChange={(e) => setPrivateKey(e.target.value)}
                              placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;...&#10;-----END RSA PRIVATE KEY-----"
                              rows={3}
                              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                              required
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {selectedProvider.id === 'docker_remote' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2 p-3 rounded-xl bg-amber-950/30 border border-amber-800/40 text-[11px] text-amber-300">
                      <strong>Security Policy:</strong> Never expose Docker port 2375 unencrypted to the public internet! Use port 2376 with TLS certificates or configure an Authorization Token.
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        Docker Remote REST API URL:
                      </label>
                      <input
                        type="text"
                        value={endpointUrl}
                        onChange={(e) => setEndpointUrl(e.target.value)}
                        placeholder="https://my-vps.com:2376 (or http://my-vps.com with auth token)"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                        required
                      />
                      <span className="text-[10px] text-slate-500 mt-1 block">
                        Exposes standard Docker Engine daemon API (/containers/json, /containers/create).
                      </span>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        ADB Streaming Host IP / Domain:
                      </label>
                      <input
                        type="text"
                        value={host}
                        onChange={(e) => setHost(e.target.value)}
                        placeholder="my-vps.com"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        ADB Port:
                      </label>
                      <input
                        type="number"
                        value={adbPort}
                        onChange={(e) => setAdbPort(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        Docker API Token / Secret (Required for non-TLS):
                      </label>
                      <input
                        type="password"
                        value={apiToken}
                        onChange={(e) => setApiToken(e.target.value)}
                        placeholder="Bearer token or authorization header"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                )}

                {selectedProvider.id === 'remote_adb' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        Android Cloud Host IP / Domain:
                      </label>
                      <input
                        type="text"
                        value={host}
                        onChange={(e) => setHost(e.target.value)}
                        placeholder="e.g. 123.45.67.89"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        ADB Port:
                      </label>
                      <input
                        type="number"
                        value={adbPort}
                        onChange={(e) => setAdbPort(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                        required
                      />
                    </div>
                  </div>
                )}

                {selectedProvider.id === 'genymotion_cloud' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        Genymotion SaaS API Token (<code className="text-indigo-400">x-api-token</code>):
                      </label>
                      <input
                        type="password"
                        value={apiToken}
                        onChange={(e) => setApiToken(e.target.value)}
                        placeholder="Generated from Genymotion Cloud portal"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-300 mb-1">
                        Device Recipe UUID:
                      </label>
                      <input
                        type="text"
                        value={recipeUuid}
                        onChange={(e) => setRecipeUuid(e.target.value)}
                        placeholder="e.g. c046e7f1-7fb1-432a-bc91-3e4b77dbf170 (Pixel 6 Android 13)"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-2 transition-all shadow-md active:scale-98"
                  >
                    <span>Save & Set Active Provider</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleTriggerAutoStart}
                    disabled={autoStarting || !selectedProvider.isConfigured}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-2 transition-all shadow-md active:scale-98"
                  >
                    {autoStarting ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Booting Android...</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5" />
                        <span>1-Click Auto Start Android</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Auto-Start Live Progress Visualizer */}
          {autoStartLogs.length > 0 && (
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-white">
                <span className="flex items-center gap-1.5">
                  <Play className="w-3.5 h-3.5 text-emerald-400" />
                  Automatic Provisioning Pipeline
                </span>
                <span className="font-mono text-indigo-400">
                  {autoStartLogs[autoStartLogs.length - 1]?.percent || 0}%
                </span>
              </div>

              <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden">
                <div
                  style={{ width: `${autoStartLogs[autoStartLogs.length - 1]?.percent || 0}%` }}
                  className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-300"
                />
              </div>

              <div className="space-y-1 font-mono text-[11px] pt-1">
                {autoStartLogs.map((log, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-slate-300">
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>{log.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <div className="text-[11px] text-slate-500">
            FREE VIRTUAL MASTER • Provider Architecture v4.0.0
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
