/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { HardDrive, Upload, Download, X, AlertCircle, RefreshCw, CheckCircle2 } from 'lucide-react';

interface FileManagerModalProps {
  isOpen: boolean;
  deviceOnline: boolean;
  deviceId: string | null;
  onClose: () => void;
}

export const FileManagerModal: React.FC<FileManagerModalProps> = ({
  isOpen,
  deviceOnline,
  deviceId,
  onClose,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isPushing, setIsPushing] = useState(false);
  const [pushResult, setPushResult] = useState<{ success: boolean; message: string } | null>(null);
  const [pullPath, setPullPath] = useState('/sdcard/Download/');

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
      setPushResult(null);
    }
  };

  const handlePushFile = async () => {
    if (!selectedFile) return;
    if (!deviceOnline) {
      setPushResult({ success: false, message: 'Cannot push file: Android device is offline.' });
      return;
    }

    setIsPushing(true);
    setPushResult(null);

    const formData = new FormData();
    formData.append('file', selectedFile);
    if (deviceId) formData.append('deviceId', deviceId);
    formData.append('remotePath', `/sdcard/Download/${selectedFile.name}`);

    try {
      const res = await fetch('/api/adb/push', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (data.success) {
        setPushResult({ success: true, message: `Successfully pushed to ${data.remotePath}` });
      } else {
        setPushResult({ success: false, message: data.error || 'Push failed' });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setPushResult({ success: false, message: 'Push Error: ' + msg });
    } finally {
      setIsPushing(false);
    }
  };

  const handlePullFile = () => {
    if (!deviceOnline) {
      alert('Android device is offline.');
      return;
    }
    const pathParam = encodeURIComponent(pullPath);
    window.open(`/api/adb/pull?path=${pathParam}${deviceId ? `&deviceId=${deviceId}` : ''}`, '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in select-none">
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-100">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <HardDrive className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Real ADB File Push & Pull</h2>
              <p className="text-[11px] text-slate-400">Transfer files directly to/from /sdcard/ on Android</p>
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
                <span className="font-semibold text-white">Device Offline:</span> File transfers require an active ADB device connection.
              </div>
            </div>
          )}

          {/* Push File Section */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="text-xs font-semibold text-slate-200">Push File from Browser to Android (adb push)</div>
            <label className="border border-dashed border-slate-800 hover:border-indigo-500/60 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer bg-slate-900/40 transition-colors">
              <Upload className="w-6 h-6 text-slate-500 mb-1" />
              <span className="text-xs text-slate-300">
                {selectedFile ? selectedFile.name : 'Select file to push to /sdcard/Download/'}
              </span>
              <input type="file" onChange={handleFileChange} className="hidden" />
            </label>

            {selectedFile && (
              <button
                onClick={handlePushFile}
                disabled={isPushing || !deviceOnline}
                className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors"
              >
                {isPushing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Execute "adb push to /sdcard/Download/"
              </button>
            )}

            {pushResult && (
              <div
                className={`p-3 rounded-lg text-xs font-mono flex items-center gap-2 ${
                  pushResult.success ? 'bg-emerald-950/40 text-emerald-300 border border-emerald-800/40' : 'bg-red-950/40 text-red-300 border border-red-800/40'
                }`}
              >
                {pushResult.success ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />}
                <span className="break-all">{pushResult.message}</span>
              </div>
            )}
          </div>

          {/* Pull File Section */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-200">Pull File from Android to Browser (adb pull)</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={pullPath}
                onChange={e => setPullPath(e.target.value)}
                placeholder="/sdcard/Download/file.ext"
                className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
              />
              <button
                onClick={handlePullFile}
                disabled={!deviceOnline || !pullPath.trim()}
                className="px-3 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 flex items-center gap-1 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-indigo-400" />
                Pull
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
