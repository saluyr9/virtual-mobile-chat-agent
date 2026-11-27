/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Smartphone,
  X,
  Copy,
  Check,
  ChevronRight,
  ChevronLeft,
  Terminal,
  ShieldCheck,
  Server,
  Download,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';

interface MobileWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  controllerUrl: string;
  pairingToken: string;
}

export const MobileWizardModal: React.FC<MobileWizardModalProps> = ({
  isOpen,
  onClose,
  controllerUrl,
  pairingToken,
}) => {
  const [currentStep, setCurrentStep] = useState(1);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  if (!isOpen) return null;

  const copyToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const steps = [
    {
      id: 1,
      title: 'Download Deployment Package',
      description: 'Download the complete, self-contained Redroid runner package to your phone or server.',
      content: (
        <div className="space-y-3">
          <p className="text-xs text-slate-300 leading-relaxed">
            The runner package contains all production Docker scripts, kernel binder loaders, 9-stage health checkers, and the secure pairing agent.
          </p>
          <div className="flex flex-col gap-2 pt-1">
            <a
              href="/api/download/runner-zip"
              className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow"
            >
              <Download className="w-4 h-4" />
              Download FREE-VIRTUAL-MASTER-REDROID-RUNNER.zip
            </a>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-400">
            <span className="text-emerald-400 font-semibold">Tip:</span> You don't need to manually transfer this if you use the 1-command installer in Step 6!
          </div>
        </div>
      ),
    },
    {
      id: 2,
      title: 'What is a Compatible Linux Server?',
      description: 'Understanding what server can run real Android AOSP.',
      content: (
        <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
          <p>
            Virtualizing a real Android phone requires a Linux server with:
          </p>
          <ul className="list-disc pl-4 space-y-1 text-slate-400">
            <li><strong className="text-white">Ubuntu 22.04 LTS / 24.04 LTS</strong> or <strong className="text-white">Debian 12</strong></li>
            <li><strong className="text-white">Linux Kernel &gt;= 5.4</strong> with Android Binder IPC support</li>
            <li><strong className="text-white">At least 2 CPU cores</strong> and <strong className="text-white">3GB+ RAM</strong></li>
            <li><strong className="text-white">Privileged Docker access</strong> (to run system_server and surfaceflinger)</li>
          </ul>
          <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-800/40 text-[11px] text-amber-300">
            <strong>Important:</strong> Google AI Studio web sandbox runs on gVisor and cannot load out-of-tree kernel modules. That's why Android runs on your external server!
          </div>
        </div>
      ),
    },
    {
      id: 3,
      title: 'Check If Your Server Is Compatible',
      description: 'Run our automated pre-flight requirements checker.',
      content: (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-300">
            Paste this command into your Linux terminal to test CPU, RAM, kernel version, and binder support:
          </p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between">
            <span className="truncate">./requirements-check.sh</span>
            <button
              onClick={() => copyToClipboard('./requirements-check.sh', 3)}
              className="ml-2 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] flex items-center gap-1 shrink-0"
            >
              {copiedIndex === 3 ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 3 ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="text-[11px] text-slate-400 space-y-1">
            <div><strong className="text-emerald-400">Success:</strong> Outputs "STATUS: 100% FULLY COMPATIBLE"</div>
            <div><strong className="text-red-400">Failure:</strong> Identifies exact missing module or insufficient RAM.</div>
          </div>
        </div>
      ),
    },
    {
      id: 4,
      title: 'How to Obtain Free Compatible Server',
      description: 'Genuine permanent free server options (no credit card trials).',
      content: (
        <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
          <p className="font-semibold text-white">Genuine Free Options:</p>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1 text-[11px]">
            <div className="text-emerald-400 font-bold">1. Oracle Cloud Always-Free Tier (Recommended)</div>
            <p className="text-slate-400">4 Ampere A1 ARM vCPUs, 24GB RAM, 200GB NVMe storage. Completely free forever. Supports ARM64 Redroid natively.</p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1 text-[11px]">
            <div className="text-emerald-400 font-bold">2. Local Home PC / Old Laptop / Homelab</div>
            <p className="text-slate-400">Install Ubuntu Desktop or Server on any spare computer or Windows WSL2 with KVM. 0 cost, 0ms local latency.</p>
          </div>
        </div>
      ),
    },
    {
      id: 5,
      title: 'Mobile-Friendly SSH Terminal Apps',
      description: 'How to control your server directly from your Android phone.',
      content: (
        <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
          <p>You can run your Linux server directly from your phone screen using free Android apps:</p>
          <div className="space-y-1.5 text-[11px]">
            <div className="p-2 rounded bg-slate-950 border border-slate-800 flex justify-between items-center">
              <div>
                <strong className="text-white">Termux</strong> (Free & Open Source)
                <p className="text-slate-400">Full Linux terminal emulator on Android.</p>
              </div>
              <span className="text-indigo-400 font-mono text-[10px]">F-Droid / GitHub</span>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800 flex justify-between items-center">
              <div>
                <strong className="text-white">JuiceSSH</strong> (Google Play)
                <p className="text-slate-400">Touch-friendly SSH client with on-screen keyboard.</p>
              </div>
              <span className="text-indigo-400 font-mono text-[10px]">Play Store</span>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800 flex justify-between items-center">
              <div>
                <strong className="text-white">Web SSH Console</strong>
                <p className="text-slate-400">Cloud dashboard browser terminal (Oracle, DigitalOcean).</p>
              </div>
              <span className="text-indigo-400 font-mono text-[10px]">Browser</span>
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 6,
      title: '1-Command Automated Mobile Setup',
      description: 'Deploy Redroid and start the secure pairing agent in 1 tap.',
      content: (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-300">
            Open your SSH app on your phone, paste this single command, and hit enter:
          </p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[10px] text-emerald-400 flex flex-col gap-2">
            <span className="break-all select-all">
              curl -fsSL {controllerUrl}/install-agent.sh | sudo bash
            </span>
            <button
              onClick={() => copyToClipboard(`curl -fsSL ${controllerUrl}/install-agent.sh | sudo bash`, 6)}
              className="self-end px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold flex items-center gap-1"
            >
              {copiedIndex === 6 ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 6 ? 'Copied to Clipboard!' : 'Copy Command'}
            </button>
          </div>
          <div className="text-[11px] text-slate-400">
            This automatically downloads the runner, sets up kernel binder, boots Android, and pairs with this website.
          </div>
        </div>
      ),
    },
    {
      id: 7,
      title: 'Manual Extract (If using ZIP)',
      description: 'If you uploaded the ZIP file to your server manually.',
      content: (
        <div className="space-y-2">
          <p className="text-xs text-slate-300">Unzip and navigate into the runner directory:</p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between">
            <span className="truncate">unzip runner.zip && cd FREE-VIRTUAL-MASTER-REDROID-RUNNER</span>
            <button
              onClick={() => copyToClipboard('unzip runner.zip && cd FREE-VIRTUAL-MASTER-REDROID-RUNNER', 7)}
              className="ml-2 px-2 py-1 rounded bg-slate-800 text-slate-200 text-[10px] flex items-center gap-1"
            >
              {copiedIndex === 7 ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 7 ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      ),
    },
    {
      id: 8,
      title: 'Run Installation Script',
      description: 'Execute deploy-redroid.sh with root privileges.',
      content: (
        <div className="space-y-2">
          <p className="text-xs text-slate-300">Start the automated Redroid container setup:</p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between">
            <span className="truncate">sudo ./deploy-redroid.sh</span>
            <button
              onClick={() => copyToClipboard('sudo ./deploy-redroid.sh', 8)}
              className="ml-2 px-2 py-1 rounded bg-slate-800 text-slate-200 text-[10px] flex items-center gap-1"
            >
              {copiedIndex === 8 ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 8 ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      ),
    },
    {
      id: 9,
      title: 'Verify Docker & Redroid Container',
      description: 'Confirm the container is running and healthy.',
      content: (
        <div className="space-y-2">
          <p className="text-xs text-slate-300">Check container status:</p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between">
            <span className="truncate">docker ps -a --filter name=virtual-master-redroid</span>
            <button
              onClick={() => copyToClipboard('docker ps -a --filter name=virtual-master-redroid', 9)}
              className="ml-2 px-2 py-1 rounded bg-slate-800 text-slate-200 text-[10px] flex items-center gap-1"
            >
              {copiedIndex === 9 ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 9 ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      ),
    },
    {
      id: 10,
      title: 'Wait for Actual Android Boot',
      description: 'Verify Android system_server finishes booting.',
      content: (
        <div className="space-y-2">
          <p className="text-xs text-slate-300">Run the 9-stage health checker:</p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between">
            <span className="truncate">./android-health-check.sh</span>
            <button
              onClick={() => copyToClipboard('./android-health-check.sh', 10)}
              className="ml-2 px-2 py-1 rounded bg-slate-800 text-slate-200 text-[10px] flex items-center gap-1"
            >
              {copiedIndex === 10 ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 10 ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            AOSP takes 15–30 seconds on first boot to populate the SQLite settings database and compile system packages.
          </p>
        </div>
      ),
    },
    {
      id: 11,
      title: 'Pair Server Securely (Zero-Port Mode)',
      description: 'Start outbound agent to connect to this website.',
      content: (
        <div className="space-y-2">
          <p className="text-xs text-slate-300">Run the pairing wizard or start agent directly:</p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between">
            <span className="truncate">node agent.js</span>
            <button
              onClick={() => copyToClipboard('node agent.js', 11)}
              className="ml-2 px-2 py-1 rounded bg-slate-800 text-slate-200 text-[10px] flex items-center gap-1"
            >
              {copiedIndex === 11 ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 11 ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Pairing Token: <code className="text-amber-300 font-mono">{pairingToken}</code>
          </p>
        </div>
      ),
    },
    {
      id: 12,
      title: 'Alternative: Direct ADB Connect over IP',
      description: 'If you prefer traditional direct ADB over public IP.',
      content: (
        <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
          <p>If you don't use the agent, open port 5555 on your server:</p>
          <div className="p-2.5 rounded-xl bg-black border border-slate-800 font-mono text-[11px] text-emerald-400 flex items-center justify-between">
            <span className="truncate">sudo ufw allow 5555/tcp</span>
            <button
              onClick={() => copyToClipboard('sudo ufw allow 5555/tcp', 12)}
              className="ml-2 px-2 py-1 rounded bg-slate-800 text-slate-200 text-[10px] flex items-center gap-1"
            >
              {copiedIndex === 12 ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedIndex === 12 ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Then in this web app's connection form, enter your server's Public IP and port 5555 and tap Connect.
          </p>
        </div>
      ),
    },
    {
      id: 13,
      title: 'Open Live Streamed Android Display!',
      description: 'Your real Android cloud phone is now connected.',
      content: (
        <div className="space-y-3 text-xs text-slate-300 leading-relaxed text-center">
          <div className="w-12 h-12 rounded-full bg-emerald-950/80 border border-emerald-600/40 text-emerald-400 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <p className="font-semibold text-white">Setup is Complete!</p>
          <p className="text-[11px] text-slate-400">
            Close this wizard to view your live Android display. Tap anywhere on the phone screen to interact with the real AOSP launcher and apps!
          </p>
          <button
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow"
          >
            Go to Virtual Phone Screen
          </button>
        </div>
      ),
    },
  ];

  const current = steps[currentStep - 1];

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 animate-in fade-in select-none">
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold text-white uppercase tracking-wider">
                Mobile Setup Wizard
              </h2>
              <p className="text-[10px] text-slate-400">
                Step {currentStep} of {steps.length}: {current.title}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Bar */}
        <div className="w-full bg-slate-950 h-1">
          <div
            className="bg-indigo-500 h-1 transition-all duration-300"
            style={{ width: `${(currentStep / steps.length) * 100}%` }}
          />
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <span>Step {currentStep}:</span>
              <span>{current.title}</span>
            </h3>
            <p className="text-xs text-slate-400">{current.description}</p>
          </div>

          <div className="pt-2">{current.content}</div>
        </div>

        {/* Footer Navigation */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <button
            onClick={() => setCurrentStep(prev => Math.max(1, prev - 1))}
            disabled={currentStep === 1}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-xs text-slate-300 flex items-center gap-1 transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Previous
          </button>

          <div className="text-[11px] font-mono text-slate-500">
            {currentStep} / {steps.length}
          </div>

          <button
            onClick={() => setCurrentStep(prev => Math.min(steps.length, prev + 1))}
            disabled={currentStep === steps.length}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-30 text-xs font-semibold text-white flex items-center gap-1 transition-colors"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
