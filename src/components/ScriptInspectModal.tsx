/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Code,
  X,
  Copy,
  Check,
  ShieldCheck,
  Download,
  AlertCircle,
  FileText,
} from 'lucide-react';
import { deviceService } from '../services/deviceService';

interface ScriptInspectModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ScriptInspectModal: React.FC<ScriptInspectModalProps> = ({ isOpen, onClose }) => {
  const [scriptContent, setScriptContent] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      deviceService.getInstallerScript().then(script => {
        setScriptContent(script);
        setLoading(false);
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(scriptContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 animate-in fade-in select-none">
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col h-[85vh] overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <Code className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold text-white uppercase tracking-wider">
                Installer Script Transparency Inspector
              </h2>
              <p className="text-[10px] text-slate-400">
                Audited bash commands executed by curl .../install-agent.sh | sudo bash
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Security Audit Badge Banner */}
        <div className="p-3 bg-slate-950/70 border-b border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-emerald-400 font-mono text-[11px]">
            <ShieldCheck className="w-4 h-4" />
            <span>Audited: Root checks, Kernel Binder, Docker pull, Systemd service, Zero public ports</span>
          </div>
          <button
            onClick={handleCopy}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied Full Script' : 'Copy Full Script'}
          </button>
        </div>

        {/* Script Content Viewer */}
        <div className="flex-1 overflow-y-auto p-4 bg-black font-mono text-[11px] text-emerald-300 leading-relaxed select-text whitespace-pre">
          {loading ? (
            <div className="text-slate-500 animate-pulse">Loading script contents...</div>
          ) : (
            scriptContent || '# No script returned'
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <span className="text-[10px] text-slate-400">
            Installation path: <code className="text-slate-300">/opt/free-virtual-master-runner</code>
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
