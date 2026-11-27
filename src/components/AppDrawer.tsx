/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Settings,
  Compass,
  Folder,
  Camera,
  Phone,
  MessageSquare,
  Terminal,
  Calculator,
  Image,
  Clock,
  Package,
  Search,
  X,
  Play,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react';
import { deviceService } from '../services/deviceService';
import { AndroidApp } from '../types/android';

interface AppDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  deviceOnline: boolean;
  onOpenApkModal?: () => void;
  onOpenReconnect?: () => void;
}

const ICON_MAP: Record<string, React.ReactNode> = {
  Settings: <Settings className="w-5 h-5" />,
  Compass: <Compass className="w-5 h-5" />,
  Folder: <Folder className="w-5 h-5" />,
  Camera: <Camera className="w-5 h-5" />,
  Phone: <Phone className="w-5 h-5" />,
  MessageSquare: <MessageSquare className="w-5 h-5" />,
  Terminal: <Terminal className="w-5 h-5" />,
  Calculator: <Calculator className="w-5 h-5" />,
  Image: <Image className="w-5 h-5" />,
  Clock: <Clock className="w-5 h-5" />,
  Package: <Package className="w-5 h-5" />,
};

export const AppDrawer: React.FC<AppDrawerProps> = ({
  isOpen,
  onClose,
  deviceOnline,
  onOpenApkModal,
  onOpenReconnect,
}) => {
  const [apps, setApps] = useState<AndroidApp[]>([]);
  const [isLiveDevice, setIsLiveDevice] = useState(false);
  const [adbError, setAdbError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [launchStatus, setLaunchStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchApps = async () => {
    setLoading(true);
    try {
      const data = await deviceService.getAppsFull();
      setApps(data.apps);
      setIsLiveDevice(data.isLiveDevice);
      setAdbError(data.adbError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchApps();
    }
  }, [isOpen, deviceOnline]);

  if (!isOpen) return null;

  const filteredApps = apps.filter((app) =>
    app.name.toLowerCase().includes(search.toLowerCase()) ||
    app.packageName.toLowerCase().includes(search.toLowerCase())
  );

  const handleLaunch = async (app: AndroidApp) => {
    if (app.id === 'apk_installer' && onOpenApkModal) {
      onOpenApkModal();
      onClose();
      return;
    }

    if (!deviceOnline && !isLiveDevice) {
      setLaunchStatus(`Cannot launch ${app.name}: Android runtime is offline.`);
      setTimeout(() => setLaunchStatus(null), 3000);
      return;
    }

    setLaunchStatus(`Dispatching intent: ${app.packageName}...`);
    try {
      const result = await deviceService.launchApp({
        packageName: app.packageName,
        activity: app.activity,
        action: app.action,
        uri: app.uri,
      });

      if (result.success) {
        setLaunchStatus(`Launched ${app.name}`);
        setTimeout(() => {
          setLaunchStatus(null);
          onClose();
        }, 1200);
      } else {
        setLaunchStatus(result.output || `Failed to launch ${app.name}`);
        setTimeout(() => setLaunchStatus(null), 3000);
      }
    } catch {
      setLaunchStatus(`Could not dispatch intent for ${app.name}`);
      setTimeout(() => setLaunchStatus(null), 2500);
    }
  };

  return (
    <div className="absolute inset-x-0 bottom-0 z-40 max-h-[85%] bg-slate-950/95 backdrop-blur-xl border-t border-slate-800 text-white rounded-t-[32px] p-4 flex flex-col shadow-2xl transition-all duration-300">
      {/* Top Grab Handle */}
      <div
        onClick={onClose}
        className="pt-1 pb-3 flex items-center justify-center cursor-pointer opacity-60 hover:opacity-100"
      >
        <div className="w-12 h-1 bg-slate-600 rounded-full" />
      </div>

      {/* Header & Status Indicator */}
      <div className="flex items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-white tracking-tight">Android Applications</h3>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded ${
              isLiveDevice
                ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                : 'bg-amber-950 text-amber-400 border border-amber-800'
            }`}
          >
            {isLiveDevice ? 'LIVE (ADB pm list)' : 'OFFLINE CATALOG'}
          </span>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-full bg-slate-850 hover:bg-slate-700 text-slate-300 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Truthful Offline Diagnostic Alert */}
      {!isLiveDevice && adbError && (
        <div className="mb-3 p-3 rounded-2xl bg-amber-950/30 border border-amber-800/40 text-[11px] text-amber-300 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ADB Disconnected
            </span>
            {onOpenReconnect && (
              <button
                onClick={() => {
                  onClose();
                  onOpenReconnect();
                }}
                className="px-2 py-0.5 rounded-lg bg-amber-900/60 hover:bg-amber-800/60 text-amber-200 text-[10px] font-medium transition-colors"
              >
                Reconnect Instance
              </button>
            )}
          </div>
          <p className="text-slate-400 leading-snug">
            Cannot query PackageManager (<code className="text-amber-300 font-mono">pm list packages</code>). An active Android OS is required to execute intent dispatches.
          </p>
        </div>
      )}

      {/* Search Input */}
      <div className="relative mb-3">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search installed packages..."
          className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
        />
      </div>

      {launchStatus && (
        <div className="mb-3 px-3 py-2 rounded-xl bg-indigo-950/90 border border-indigo-700/80 text-xs text-indigo-300 flex items-center gap-2 animate-fade-in">
          <Play className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
          <span>{launchStatus}</span>
        </div>
      )}

      {/* App Grid */}
      <div className="flex-1 overflow-y-auto grid grid-cols-4 gap-2.5 p-1 pb-4">
        {filteredApps.map((app) => (
          <button
            key={app.id}
            onClick={() => handleLaunch(app)}
            className="flex flex-col items-center text-center p-2 rounded-2xl bg-slate-900/60 hover:bg-slate-850 active:scale-95 transition-all group border border-slate-800/50"
            title={`${app.name} (${app.packageName})`}
          >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-950 to-slate-850 border border-indigo-700/40 flex items-center justify-center text-indigo-400 group-hover:text-white group-hover:scale-105 transition-all shadow-md">
              {ICON_MAP[app.icon] || <Package className="w-5 h-5" />}
            </div>
            <span className="text-[11px] font-medium text-slate-200 mt-1.5 line-clamp-1 w-full">
              {app.name}
            </span>
          </button>
        ))}

        {/* Quick APK Install action in drawer */}
        {onOpenApkModal && (
          <button
            onClick={() => {
              onOpenApkModal();
              onClose();
            }}
            className="flex flex-col items-center text-center p-2 rounded-2xl bg-emerald-950/40 hover:bg-emerald-950/70 active:scale-95 transition-all group border border-emerald-800/40"
            title="Install third-party APK from storage"
          >
            <div className="w-11 h-11 rounded-2xl bg-emerald-900/60 border border-emerald-700/60 flex items-center justify-center text-emerald-400 group-hover:text-white transition-all shadow-md">
              <Package className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-medium text-emerald-300 mt-1.5 line-clamp-1 w-full">
              Install APK
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
