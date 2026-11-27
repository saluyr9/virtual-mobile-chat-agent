/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  RotateCw,
  Maximize2,
  Minimize2,
  Camera,
  Package,
  HardDrive,
  Terminal,
  Activity,
  Download,
  RefreshCw,
  Smartphone,
  Server,
  Cpu,
} from 'lucide-react';
import { deviceService } from '../services/deviceService';

interface ControlToolbarProps {
  deviceOnline: boolean;
  deviceId: string | null;
  isLandscape: boolean;
  onToggleRotate: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenApkModal: () => void;
  onOpenFileModal: () => void;
  onOpenAdbModal: () => void;
  onOpenDiagnostics: () => void;
  onOpenWizard: () => void;
  onOpenInfrastructure: () => void;
  onOpenProviderManager?: () => void;
  onTakeScreenshot: () => void;
  onRebootDevice: () => void;
}


export const ControlToolbar: React.FC<ControlToolbarProps> = ({
  deviceOnline,
  deviceId,
  isLandscape,
  onToggleRotate,
  isFullscreen,
  onToggleFullscreen,
  onOpenApkModal,
  onOpenFileModal,
  onOpenAdbModal,
  onOpenDiagnostics,
  onOpenWizard,
  onOpenInfrastructure,
  onOpenProviderManager,
  onTakeScreenshot,
  onRebootDevice,
}) => {

  const lifecycle = deviceService.getLifecycleState();

  const getStatusText = () => {
    if (deviceOnline) return `ONLINE (${deviceId || 'device'})`;
    if (lifecycle === 'STANDBY') return 'STANDBY';
    if (lifecycle === 'ERROR') return 'ERROR';
    return `${lifecycle}...`;
  };

  const getStatusStyle = () => {
    if (deviceOnline) return 'bg-emerald-950/80 text-emerald-400 border-emerald-800/60';
    if (lifecycle === 'STANDBY') return 'bg-slate-900 text-slate-400 border-slate-800';
    if (lifecycle === 'ERROR') return 'bg-red-950/80 text-red-400 border-red-800/60';
    return 'bg-blue-950/80 text-blue-400 border-blue-800/60';
  };

  return (
    <header className="w-full bg-slate-900/90 border-b border-slate-800/80 px-3 sm:px-4 py-2 flex items-center justify-between gap-3 backdrop-blur-md select-none shrink-0 z-40">
      {/* Brand & Real Connection State */}
      <div className="flex items-center gap-2.5">
        <span className="text-xs sm:text-sm font-bold text-white tracking-tight whitespace-nowrap shrink-0">
          FREE VIRTUAL MASTER
        </span>
        <div
          onClick={onOpenDiagnostics}
          className={`cursor-pointer px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-mono flex items-center gap-1.5 transition-colors border ${getStatusStyle()}`}
          title="Click to view device & host diagnostics"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              deviceOnline
                ? 'bg-emerald-400 animate-pulse'
                : lifecycle === 'STANDBY'
                ? 'bg-slate-400'
                : 'bg-blue-400 animate-pulse'
            }`}
          />
          <span className="font-semibold">{getStatusText()}</span>
        </div>
      </div>

      {/* Real Controls Toolbar */}
      <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none py-0.5">
        {/* Rotate Screen */}
        <button
          onClick={onToggleRotate}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 active:scale-95 transition-all"
          title={isLandscape ? 'Rotate to Portrait' : 'Rotate to Landscape'}
        >
          <RotateCw className="w-4 h-4" />
        </button>

        {/* Screenshot */}
        <button
          onClick={onTakeScreenshot}
          disabled={!deviceOnline}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 disabled:opacity-40 active:scale-95 transition-all"
          title={deviceOnline ? 'Capture Real Android Screencap' : 'Screenshot disabled: Android Offline'}
        >
          <Camera className="w-4 h-4" />
        </button>

        {/* APK Installer */}
        <button
          onClick={onOpenApkModal}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 active:scale-95 transition-all"
          title="Real ADB Package Installer"
        >
          <Package className="w-4 h-4 text-emerald-400" />
        </button>

        {/* File Manager */}
        <button
          onClick={onOpenFileModal}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 active:scale-95 transition-all"
          title="Real File Push/Pull (/sdcard/)"
        >
          <HardDrive className="w-4 h-4 text-blue-400" />
        </button>

        {/* ADB Terminal */}
        <button
          onClick={onOpenAdbModal}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 active:scale-95 transition-all"
          title="ADB Terminal & Target Manager"
        >
          <Terminal className="w-4 h-4 text-amber-400" />
        </button>

        {/* Host Diagnostics */}
        <button
          onClick={onOpenDiagnostics}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 active:scale-95 transition-all"
          title="Host & Hardware Diagnostics"
        >
          <Activity className="w-4 h-4 text-teal-400" />
        </button>

        {/* Hosting Providers */}
        {onOpenProviderManager && (
          <button
            onClick={onOpenProviderManager}
            className="p-1.5 sm:p-2 rounded-xl bg-emerald-600/20 text-emerald-300 hover:text-white hover:bg-emerald-600/40 border border-emerald-500/30 active:scale-95 transition-all flex items-center gap-1"
            title="Android Hosting Providers (Docker / Genymotion / Remote ADB)"
          >
            <Cpu className="w-4 h-4 text-emerald-400" />
            <span className="hidden md:inline text-[11px] font-semibold">Providers</span>
          </button>
        )}

        {/* Infrastructure Settings */}
        <button
          onClick={onOpenInfrastructure}
          className="p-1.5 sm:p-2 rounded-xl bg-indigo-600/20 text-indigo-300 hover:text-white hover:bg-indigo-600/40 border border-indigo-500/30 active:scale-95 transition-all flex items-center gap-1"
          title="Infrastructure & Server Setup"
        >
          <Server className="w-4 h-4 text-indigo-400" />
          <span className="hidden md:inline text-[11px] font-semibold">Infrastructure</span>
        </button>


        {/* Reboot Target */}
        <button
          onClick={onRebootDevice}
          disabled={!deviceOnline}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 disabled:opacity-40 active:scale-95 transition-all"
          title={deviceOnline ? 'Reboot Target Android (adb reboot)' : 'Reboot disabled: Android Offline'}
        >
          <RefreshCw className="w-4 h-4" />
        </button>

        {/* Fullscreen Toggle */}
        <button
          onClick={onToggleFullscreen}
          className="p-1.5 sm:p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 active:scale-95 transition-all"
          title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
};
