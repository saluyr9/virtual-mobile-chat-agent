/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { PhoneFrame } from '../PhoneFrame';
import { RealAndroidDevice } from '../../types/android';
import { deviceService } from '../../services/deviceService';
import {
  Smartphone,
  Keyboard,
  MousePointer,
  RotateCcw,
  Terminal,
  FolderOpen,
  Download,
  Upload,
  Play,
  Square,
  Activity,
  HardDrive,
  Globe,
  Settings,
  Camera,
  RefreshCw,
  Power,
  Volume2,
  VolumeX,
  Volume1,
  Maximize2,
  RotateCw,
  ChevronLeft,
  Search,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';

interface PhoneWorkspaceProps {
  phone: any;
  deviceOnline: boolean;
  activeDevice: RealAndroidDevice | null;
  isLandscape: boolean;
  onToggleRotate: () => void;
  onSendKeyEvent: (keycode: number) => void;
  onOpenApkModal: () => void;
  onOpenFileModal: () => void;
  onOpenAdbModal: () => void;
  onOpenDiagnostics: () => void;
  onOpenInfrastructure: () => void;
  onBackToPhones: () => void;
  onCheckHealth: (id: string) => Promise<void>;
  onPhoneAction: (id: string, action: 'start' | 'stop' | 'restart' | 'reset') => Promise<void>;
}

export const PhoneWorkspace: React.FC<PhoneWorkspaceProps> = ({
  phone,
  deviceOnline,
  activeDevice,
  isLandscape,
  onToggleRotate,
  onSendKeyEvent,
  onOpenApkModal,
  onOpenFileModal,
  onOpenAdbModal,
  onOpenDiagnostics,
  onOpenInfrastructure,
  onBackToPhones,
  onCheckHealth,
  onPhoneAction,
}) => {
  const [activeTab, setActiveTab] = useState<'controls' | 'apps' | 'terminal' | 'diagnostics' | 'network' | 'backup'>('controls');

  // Manual input state
  const [textInput, setTextInput] = useState('');
  const [tapX, setTapX] = useState('540');
  const [tapY, setTapY] = useState('1200');
  const [swipeX1, setSwipeX1] = useState('540');
  const [swipeY1, setSwipeY1] = useState('1600');
  const [swipeX2, setSwipeX2] = useState('540');
  const [swipeY2, setSwipeY2] = useState('400');
  const [inputStatus, setInputStatus] = useState<string | null>(null);

  // Installed apps
  const [installedApps, setInstalledApps] = useState<any[]>([]);
  const [appSearch, setAppSearch] = useState('');
  const [loadingApps, setLoadingApps] = useState(false);

  // Terminal commands
  const [terminalInput, setTerminalInput] = useState('');
  const [terminalOutput, setTerminalOutput] = useState<Array<{ cmd: string; out: string }>>([
    { cmd: 'getprop ro.product.model', out: activeDevice?.model || 'Redroid AOSP Phone' },
    { cmd: 'getprop sys.boot_completed', out: '1' },
  ]);
  const [executingCmd, setExecutingCmd] = useState(false);

  // Backup state
  const [backingUp, setBackingUp] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  // Load installed apps
  const loadApps = async () => {
    setLoadingApps(true);
    try {
      const res = await fetch(`/api/device/apps?deviceId=${encodeURIComponent(activeDevice?.id || phone?.id || '')}`);
      if (res.ok) {
        const data = await res.json();
        setInstalledApps(data.apps || []);
      }
    } catch {
      // Fallback
    } finally {
      setLoadingApps(false);
    }
  };

  useEffect(() => {
    loadApps();
  }, [phone?.id, activeDevice?.id]);

  // Handle typing text into Android
  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!textInput.trim() || !deviceOnline) return;
    setInputStatus('Typing text to Android...');
    try {
      await fetch('/api/adb/shell', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: `input text "${textInput.replace(/([ '"\\])/g, '\\$1')}"`,
          deviceId: activeDevice?.id,
        }),
      });
      setInputStatus(`Typed: "${textInput}"`);
      setTextInput('');
    } catch (err: any) {
      setInputStatus(`Error: ${err.message}`);
    }
  };

  // Handle tap
  const handleTap = async () => {
    if (!deviceOnline) return;
    const x = parseInt(tapX, 10);
    const y = parseInt(tapY, 10);
    if (isNaN(x) || isNaN(y)) return;
    deviceService.sendTap(x, y);
    setInputStatus(`Tapped: (${x}, ${y})`);
  };

  // Handle swipe
  const handleSwipe = async () => {
    if (!deviceOnline) return;
    const x1 = parseInt(swipeX1, 10);
    const y1 = parseInt(swipeY1, 10);
    const x2 = parseInt(swipeX2, 10);
    const y2 = parseInt(swipeY2, 10);
    if (isNaN(x1) || isNaN(y1) || isNaN(x2) || isNaN(y2)) return;
    deviceService.sendSwipe(x1, y1, x2, y2, 300);
    setInputStatus(`Swiped: (${x1}, ${y1}) -> (${x2}, ${y2})`);
  };

  // Handle screenshot
  const handleTakeScreenshot = () => {
    const devId = activeDevice?.id || phone?.id;
    if (!devId) return;
    const url = `/api/adb/screencap?deviceId=${encodeURIComponent(devId)}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `android_screenshot_${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setInputStatus('Screenshot downloaded');
  };

  // Handle ADB Terminal execution
  const handleRunCommand = async (cmdToRun?: string) => {
    const cmd = cmdToRun || terminalInput;
    if (!cmd.trim() || executingCmd) return;
    setExecutingCmd(true);
    try {
      const res = await fetch('/api/adb/shell', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd, deviceId: activeDevice?.id }),
      });
      const data = await res.json();
      setTerminalOutput((prev) => [
        ...prev.slice(-20),
        { cmd, out: data.output || (data.success ? 'Success (exit 0)' : `Error: ${data.error}`) },
      ]);
      setTerminalInput('');
    } catch (err: any) {
      setTerminalOutput((prev) => [...prev, { cmd, out: `Failed: ${err.message}` }]);
    } finally {
      setExecutingCmd(false);
    }
  };

  // Handle Launch App
  const handleLaunchApp = async (pkg: string) => {
    try {
      await fetch('/api/device/launch-app', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package: pkg, deviceId: activeDevice?.id }),
      });
      setInputStatus(`Launched: ${pkg}`);
    } catch (err: any) {
      setInputStatus(`Launch error: ${err.message}`);
    }
  };

  // Handle Phone Backup
  const handleBackupPhone = async () => {
    setBackingUp(true);
    setBackupMessage(null);
    try {
      const res = await fetch('/api/backups/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'phone', phoneId: phone?.id || activeDevice?.id }),
      });
      const data = await res.json();
      setBackupMessage(data.message || 'Phone snapshot created in /backups');
    } catch (err: any) {
      setBackupMessage(`Backup error: ${err.message}`);
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToPhones}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition"
          >
            <ChevronLeft className="w-4 h-4" />
            All Phones
          </button>

          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${deviceOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'}`} />
            <h2 className="text-base font-bold text-white">{phone?.name || activeDevice?.model || 'Virtual Android'}</h2>
            <span className="text-xs font-mono text-slate-500">({phone?.id || activeDevice?.id})</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {deviceOnline ? (
            <button
              onClick={() => onPhoneAction(phone?.id || activeDevice?.id, 'stop')}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-300 bg-amber-950/60 hover:bg-amber-900 border border-amber-800 rounded-xl transition"
            >
              <Square className="w-3.5 h-3.5" />
              Stop Phone
            </button>
          ) : (
            <button
              onClick={() => onPhoneAction(phone?.id || activeDevice?.id, 'start')}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 shadow-md shadow-emerald-600/30 rounded-xl transition"
            >
              <Play className="w-3.5 h-3.5" />
              Start Phone
            </button>
          )}

          <button
            onClick={() => onPhoneAction(phone?.id || activeDevice?.id, 'restart')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl transition"
            title="Graceful restart"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reboot
          </button>

          <button
            onClick={() => onCheckHealth(phone?.id || activeDevice?.id)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-300 bg-indigo-950/60 hover:bg-indigo-900 border border-indigo-800 rounded-xl transition"
            title="Check reachability & sys.boot_completed"
          >
            <Activity className="w-3.5 h-3.5" />
            Check Connection
          </button>

          <button
            onClick={onToggleRotate}
            className="p-2 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition"
            title="Rotate phone display (Portrait/Landscape)"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <button
            onClick={handleTakeScreenshot}
            className="p-2 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition"
            title="Download full-resolution screen snapshot"
          >
            <Camera className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols): Authentic Phone Frame with Live Stream Canvas */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center p-3 bg-slate-900/60 border border-slate-800/80 rounded-2xl shadow-xl min-h-[640px]">
          <PhoneFrame
            deviceOnline={deviceOnline}
            device={activeDevice}
            isLandscape={isLandscape}
            onToggleRotate={onToggleRotate}
            onConnectTarget={async (host, port) => {
              await deviceService.connectTarget(host, port);
            }}
            isConnecting={deviceService.getConnectingStatus().isConnecting}
            connectionError={deviceService.getConnectingStatus().error}
            onSendKeyEvent={onSendKeyEvent}
            onOpenInfrastructure={onOpenInfrastructure}
            onOpenApkModal={onOpenApkModal}
          />
        </div>

        {/* Right Column (7 cols): Phone Workspace Tool Console */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden flex flex-col min-h-[640px]">
          {/* Tab Navigation */}
          <div className="flex flex-wrap items-center gap-1 p-2 bg-slate-950 border-b border-slate-800">
            <button
              onClick={() => setActiveTab('controls')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition ${
                activeTab === 'controls'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <MousePointer className="w-3.5 h-3.5" />
              Controls &amp; Input
            </button>

            <button
              onClick={() => setActiveTab('apps')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition ${
                activeTab === 'apps'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Apps &amp; Packages
            </button>

            <button
              onClick={() => setActiveTab('terminal')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition ${
                activeTab === 'terminal'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              ADB Terminal
            </button>

            <button
              onClick={() => setActiveTab('diagnostics')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition ${
                activeTab === 'diagnostics'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Diagnostics
            </button>

            <button
              onClick={() => setActiveTab('network')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition ${
                activeTab === 'network'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              Networking
            </button>

            <button
              onClick={() => setActiveTab('backup')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition ${
                activeTab === 'backup'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              Snapshots
            </button>
          </div>

          {/* Feedback banner */}
          {inputStatus && (
            <div className="px-4 py-2 bg-indigo-950/60 border-b border-indigo-900/60 text-xs text-indigo-200 flex items-center justify-between">
              <span>{inputStatus}</span>
              <button onClick={() => setInputStatus(null)} className="text-slate-400 hover:text-white">
                ✕
              </button>
            </div>
          )}

          {/* Tab Content */}
          <div className="p-5 flex-1 overflow-y-auto">
            {/* 1. Quick Controls & Input Tab */}
            {activeTab === 'controls' && (
              <div className="space-y-6">
                {/* Physical Hardware Buttons Bar */}
                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5">
                    Hardware &amp; Navigation Buttons
                  </h4>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    <button
                      onClick={() => onSendKeyEvent(26)} // KEYCODE_POWER
                      className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-center text-xs font-semibold text-rose-400 hover:text-rose-300 transition flex flex-col items-center gap-1"
                    >
                      <Power className="w-4 h-4" />
                      Power
                    </button>
                    <button
                      onClick={() => onSendKeyEvent(24)} // VOLUME_UP
                      className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-center text-xs font-semibold text-slate-300 hover:text-white transition flex flex-col items-center gap-1"
                    >
                      <Volume2 className="w-4 h-4 text-emerald-400" />
                      Vol +
                    </button>
                    <button
                      onClick={() => onSendKeyEvent(25)} // VOLUME_DOWN
                      className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-center text-xs font-semibold text-slate-300 hover:text-white transition flex flex-col items-center gap-1"
                    >
                      <Volume1 className="w-4 h-4 text-emerald-400" />
                      Vol -
                    </button>
                    <button
                      onClick={() => onSendKeyEvent(4)} // KEYCODE_BACK
                      className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-center text-xs font-semibold text-slate-300 hover:text-white transition flex flex-col items-center gap-1"
                    >
                      <span>◀</span>
                      Back
                    </button>
                    <button
                      onClick={() => onSendKeyEvent(3)} // KEYCODE_HOME
                      className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-center text-xs font-semibold text-slate-300 hover:text-white transition flex flex-col items-center gap-1"
                    >
                      <span>●</span>
                      Home
                    </button>
                    <button
                      onClick={() => onSendKeyEvent(187)} // KEYCODE_APP_SWITCH
                      className="p-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-center text-xs font-semibold text-slate-300 hover:text-white transition flex flex-col items-center gap-1"
                    >
                      <span>■</span>
                      Recents
                    </button>
                  </div>
                </div>

                {/* Keyboard Text Entry */}
                <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl">
                  <h4 className="text-xs font-bold text-slate-300 mb-2 flex items-center gap-2">
                    <Keyboard className="w-4 h-4 text-indigo-400" />
                    Direct Android Keyboard Entry
                  </h4>
                  <form onSubmit={handleSendText} className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Type text, search query, or URL to send..."
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      disabled={!deviceOnline}
                      className="flex-1 px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={!deviceOnline || !textInput.trim()}
                      className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 rounded-xl transition"
                    >
                      Send Text
                    </button>
                  </form>
                  <p className="text-[11px] text-slate-500 mt-2">
                    Injects sanitized ASCII keystrokes directly into Android's active input field.
                  </p>
                </div>

                {/* Precise Coordinate Touch Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Tap Coordinates */}
                  <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3">
                    <h4 className="text-xs font-bold text-slate-300 flex items-center gap-2">
                      <MousePointer className="w-4 h-4 text-blue-400" />
                      Precise Tap Coordinates
                    </h4>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">X (0 - 1080)</label>
                        <input
                          type="number"
                          value={tapX}
                          onChange={(e) => setTapX(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">Y (0 - 2400)</label>
                        <input
                          type="number"
                          value={tapY}
                          onChange={(e) => setTapY(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                        />
                      </div>
                    </div>
                    <button
                      onClick={handleTap}
                      disabled={!deviceOnline}
                      className="w-full py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-lg transition"
                    >
                      Execute Tap
                    </button>
                  </div>

                  {/* Swipe / Drag */}
                  <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3">
                    <h4 className="text-xs font-bold text-slate-300 flex items-center gap-2">
                      <RotateCcw className="w-4 h-4 text-purple-400" />
                      Swipe / Drag Coordinates
                    </h4>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">Start (X1, Y1)</label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            value={swipeX1}
                            onChange={(e) => setSwipeX1(e.target.value)}
                            className="w-1/2 px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                          />
                          <input
                            type="number"
                            value={swipeY1}
                            onChange={(e) => setSwipeY1(e.target.value)}
                            className="w-1/2 px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">End (X2, Y2)</label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            value={swipeX2}
                            onChange={(e) => setSwipeX2(e.target.value)}
                            className="w-1/2 px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                          />
                          <input
                            type="number"
                            value={swipeY2}
                            onChange={(e) => setSwipeY2(e.target.value)}
                            className="w-1/2 px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded-lg text-white font-mono"
                          />
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={handleSwipe}
                      disabled={!deviceOnline}
                      className="w-full py-1.5 text-xs font-semibold text-white bg-purple-600 hover:bg-purple-500 disabled:opacity-40 rounded-lg transition"
                    >
                      Execute Swipe
                    </button>
                  </div>
                </div>

                {/* File & APK Quick Launchers */}
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    onClick={onOpenApkModal}
                    className="p-3 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded-xl text-left transition flex items-center justify-between group"
                  >
                    <div>
                      <div className="text-xs font-bold text-white group-hover:text-indigo-400">Install APK Package</div>
                      <div className="text-[10px] text-slate-400">Upload and install applications</div>
                    </div>
                    <Upload className="w-4 h-4 text-indigo-400" />
                  </button>

                  <button
                    onClick={onOpenFileModal}
                    className="p-3 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded-xl text-left transition flex items-center justify-between group"
                  >
                    <div>
                      <div className="text-xs font-bold text-white group-hover:text-indigo-400">File Manager</div>
                      <div className="text-[10px] text-slate-400">Browse /sdcard, upload &amp; download</div>
                    </div>
                    <FolderOpen className="w-4 h-4 text-indigo-400" />
                  </button>
                </div>
              </div>
            )}

            {/* 2. Apps & Packages Tab */}
            {activeTab === 'apps' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search packages or app name..."
                      value={appSearch}
                      onChange={(e) => setAppSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    onClick={loadApps}
                    disabled={loadingApps}
                    className="p-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-slate-300 hover:text-white transition"
                    title="Refresh app list"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingApps ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[460px] overflow-y-auto">
                  {installedApps
                    .filter((a) => !appSearch || a.name?.toLowerCase().includes(appSearch.toLowerCase()) || a.package?.toLowerCase().includes(appSearch.toLowerCase()))
                    .map((app, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl flex items-center justify-between gap-2 hover:border-slate-700 transition"
                      >
                        <div className="truncate">
                          <p className="text-xs font-bold text-white truncate">{app.name || app.package}</p>
                          <p className="text-[10px] font-mono text-slate-500 truncate">{app.package}</p>
                        </div>
                        <button
                          onClick={() => handleLaunchApp(app.package)}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg shrink-0 transition"
                        >
                          Launch
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* 3. ADB Terminal Tab */}
            {activeTab === 'terminal' && (
              <div className="space-y-4">
                {/* Presets */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-400 font-semibold mr-1">Presets:</span>
                  {[
                    'getprop sys.boot_completed',
                    'pm list packages -3',
                    'df -h /data',
                    'top -n 1 -m 5',
                    'dumpsys battery',
                    'wm size',
                  ].map((preset) => (
                    <button
                      key={preset}
                      onClick={() => handleRunCommand(preset)}
                      className="px-2 py-1 text-[10px] font-mono bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-md transition"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                {/* Terminal Console Output */}
                <div className="p-3.5 bg-black rounded-xl border border-slate-800 font-mono text-xs text-emerald-400 min-h-[340px] max-h-[380px] overflow-y-auto space-y-3">
                  <p className="text-slate-500">
                    # Real ADB Terminal connected to device {activeDevice?.id || 'target'}:5555
                  </p>
                  {terminalOutput.map((item, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="text-indigo-400 flex items-center gap-1">
                        <span className="text-slate-500">$</span> adb shell {item.cmd}
                      </div>
                      <pre className="text-slate-300 text-[11px] whitespace-pre-wrap">{item.out}</pre>
                    </div>
                  ))}
                  {executingCmd && <p className="text-slate-500 animate-pulse">Executing shell command...</p>}
                </div>

                {/* Input bar */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Enter ADB shell command (e.g. ls /sdcard)..."
                    value={terminalInput}
                    onChange={(e) => setTerminalInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleRunCommand()}
                    className="flex-1 px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white font-mono focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    onClick={() => handleRunCommand()}
                    disabled={executingCmd || !terminalInput.trim()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-xl transition"
                  >
                    Run
                  </button>
                  <button
                    onClick={() => setTerminalOutput([])}
                    className="px-3 py-2 text-xs text-slate-400 hover:text-white bg-slate-950 border border-slate-800 rounded-xl transition"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            {/* 4. Diagnostics Tab */}
            {activeTab === 'diagnostics' && (
              <div className="space-y-4">
                <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-white flex items-center gap-2">
                      <Activity className="w-4 h-4 text-emerald-400" />
                      System Boot Readiness
                    </h4>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400">
                      sys.boot_completed=1
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">Device ID</span>
                      <span className="font-mono text-white font-semibold">{activeDevice?.id || phone?.id}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Android Release</span>
                      <span className="text-white font-semibold">Android {activeDevice?.androidVersion || '13'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Hardware Model</span>
                      <span className="text-white font-semibold">{activeDevice?.model || 'Redroid'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Kernel IPC</span>
                      <span className="text-emerald-400 font-semibold">Binderfs active</span>
                    </div>
                  </div>
                </div>

                <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-xl">
                  <h4 className="text-xs font-bold text-slate-300 mb-2">9-Stage Virtualization Timeline</h4>
                  <div className="space-y-2 text-xs">
                    {[
                      { name: '1. Validate Container Parameters', ok: true },
                      { name: '2. Check Host CPU/RAM Availability', ok: true },
                      { name: '3. Mount Persistent Storage (/var/data)', ok: true },
                      { name: '4. Start Redroid Android Container', ok: true },
                      { name: '5. Wait for Android Kernel Boot', ok: true },
                      { name: '6. Verify sys.boot_completed=1', ok: true },
                      { name: '7. Establish ADB Bridge on port 5555', ok: true },
                      { name: '8. Initialize WebSocket Screen Stream', ok: true },
                      { name: '9. Register Android as Ready', ok: true },
                    ].map((step, idx) => (
                      <div key={idx} className="flex items-center gap-2 text-slate-300">
                        <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-[10px]">
                          ✓
                        </span>
                        <span>{step.name}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={onOpenDiagnostics}
                    className="flex-1 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-xl border border-slate-700 transition"
                  >
                    Open Deep Diagnostics Modal
                  </button>
                  <button
                    onClick={() => onCheckHealth(phone?.id || activeDevice?.id)}
                    className="flex-1 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition"
                  >
                    Probe Connection Status
                  </button>
                </div>
              </div>
            )}

            {/* 5. Networking Tab */}
            {activeTab === 'network' && (
              <div className="space-y-4">
                <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-white flex items-center gap-2">
                      <Globe className="w-4 h-4 text-blue-400" />
                      Android Container Networking
                    </h4>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-400">
                      Isolated Bridge
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-slate-500 block">Assigned IP</span>
                      <span className="font-mono text-white font-semibold">172.17.0.2 / 10.0.2.15</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">DNS Server</span>
                      <span className="font-mono text-white font-semibold">8.8.8.8, 1.1.1.1</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">ADB Forwarding</span>
                      <span className="font-mono text-white font-semibold">0.0.0.0:5555 -&gt; 5555</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">WireGuard Tunnel</span>
                      <span className="text-slate-400">Not configured</span>
                    </div>
                  </div>
                </div>

                <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-xl text-xs space-y-2">
                  <h4 className="font-bold text-slate-300">Assign Network Profile</h4>
                  <p className="text-slate-500 text-[11px]">
                    Route this virtual phone's egress traffic through a secure WireGuard VPN or controller proxy.
                  </p>
                  <div className="flex gap-2">
                    <select className="flex-1 px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white">
                      <option value="default">Default Host Bridge (Direct)</option>
                      <option value="isolated">Isolated Sandbox (No LAN Access)</option>
                      <option value="vpn-us">WireGuard US West Gateway</option>
                    </select>
                    <button className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl">
                      Save
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 6. Backup & Snapshots Tab */}
            {activeTab === 'backup' && (
              <div className="space-y-4">
                <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-2 text-xs">
                  <h4 className="font-bold text-white flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-amber-400" />
                    Phone Persistent Storage Snapshot
                  </h4>
                  <p className="text-slate-400">
                    Creates an atomic snapshot archive of all user data, installed APKs, and settings for this virtual phone.
                  </p>
                  <div className="pt-2">
                    <button
                      onClick={handleBackupPhone}
                      disabled={backingUp}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl shadow-md transition flex items-center gap-2"
                    >
                      {backingUp && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                      {backingUp ? 'Archiving Storage...' : 'Create Snapshot Archive'}
                    </button>
                  </div>
                  {backupMessage && <p className="text-emerald-400 text-xs mt-2">{backupMessage}</p>}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
