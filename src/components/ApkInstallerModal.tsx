/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Package, Upload, CheckCircle2, X, AlertCircle, RefreshCw } from 'lucide-react';

interface ApkInstallerModalProps {
  isOpen: boolean;
  deviceOnline: boolean;
  deviceId: string | null;
  onClose: () => void;
}

export const ApkInstallerModal: React.FC<ApkInstallerModalProps> = ({
  isOpen,
  deviceOnline,
  deviceId,
  onClose,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installResult, setInstallResult] = useState<{ success: boolean; output: string } | null>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
      setInstallResult(null);
    }
  };

  const handleInstall = async () => {
    if (!selectedFile) return;

    if (!deviceOnline) {
      setInstallResult({
        success: false,
        output: 'Installation Aborted: No Android device or emulator is connected to ADB.',
      });
      return;
    }

    setIsInstalling(true);
    setInstallResult(null);

    const formData = new FormData();
    formData.append('apk', selectedFile);
    if (deviceId) {
      formData.append('deviceId', deviceId);
    }

    try {
      const res = await fetch('/api/adb/install', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      setInstallResult({
        success: data.success,
        output: data.output || data.error || (data.success ? 'Success' : 'Install failed'),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setInstallResult({ success: false, output: 'Network/Server Error: ' + msg });
    } finally {
      setIsInstalling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in select-none">
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-100">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Real ADB APK Package Installer</h2>
              <p className="text-[11px] text-slate-400">Installs packages directly via adb install -r -g</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {!deviceOnline && (
            <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-800/40 flex items-start gap-2.5 text-xs text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
              <div>
                <span className="font-semibold text-white">Device Offline:</span> An Android instance must be connected to ADB before packages can be installed.
              </div>
            </div>
          )}

          {/* File Picker */}
          <label className="border-2 border-dashed border-slate-800 hover:border-indigo-500/60 rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer bg-slate-950/60 transition-colors group">
            <Upload className="w-8 h-8 text-slate-500 group-hover:text-indigo-400 mb-2 transition-colors" />
            <span className="text-xs font-semibold text-slate-200">
              {selectedFile ? `Selected: ${selectedFile.name} (${(selectedFile.size / 1024 / 1024).toFixed(2)} MB)` : 'Choose or drop .apk file from your phone'}
            </span>
            <span className="text-[11px] text-slate-500 mt-1">
              Supports standard Android application binaries (.apk)
            </span>
            <input type="file" accept=".apk" onChange={handleFileChange} className="hidden" />
          </label>

          {/* Action Button */}
          {selectedFile && (
            <button
              onClick={handleInstall}
              disabled={isInstalling || !deviceOnline}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow"
            >
              {isInstalling ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Running real "adb install -r -g {selectedFile.name}"...
                </>
              ) : (
                <>
                  <Package className="w-4 h-4" />
                  Execute Real ADB Install
                </>
              )}
            </button>
          )}

          {/* Real Command Output */}
          {installResult && (
            <div
              className={`p-4 rounded-xl border text-xs font-mono space-y-1.5 ${
                installResult.success
                  ? 'bg-emerald-950/30 border-emerald-800/40 text-emerald-300'
                  : 'bg-red-950/30 border-red-800/40 text-red-300'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                {installResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-400" />
                )}
                <span>{installResult.success ? 'ADB Install Output: SUCCESS' : 'ADB Install Output: FAILED'}</span>
              </div>
              <pre className="p-2.5 rounded bg-black/60 whitespace-pre-wrap text-[11px] leading-relaxed">
                {installResult.output}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
