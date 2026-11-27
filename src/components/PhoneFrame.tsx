/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState, useEffect } from 'react';
import { RealAndroidStream } from './RealAndroidStream';
import { StatusBar } from './StatusBar';
import { QuickSettingsPanel } from './QuickSettingsPanel';
import { AndroidNavigationBar } from './AndroidNavigationBar';
import { AppDrawer } from './AppDrawer';
import { ReconnectModal } from './ReconnectModal';
import { ProviderManagerModal } from './ProviderManagerModal';
import { RealAndroidDevice, InstanceLifecycleState } from '../types/android';
import { deviceService } from '../services/deviceService';

import {
  Smartphone,
  RefreshCw,
  Server,
  Settings,
  Grid,
  Volume2,
  VolumeX,
  Volume1,
  Power,
  Play,
  CheckCircle2,
  Zap,
  Cpu,
} from 'lucide-react';


interface PhoneFrameProps {
  deviceOnline: boolean;
  device: RealAndroidDevice | null;
  isLandscape: boolean;
  onToggleRotate: () => void;
  onConnectTarget: (host: string, port: string) => Promise<void>;
  isConnecting: boolean;
  connectionError: string | null;
  onSendKeyEvent: (keycode: number) => void;
  onOpenInfrastructure: () => void;
  onOpenApkModal: () => void;
}

export const PhoneFrame: React.FC<PhoneFrameProps> = ({
  deviceOnline,
  device,
  isLandscape,
  onToggleRotate,
  onConnectTarget,
  isConnecting,
  connectionError,
  onSendKeyEvent,
  onOpenInfrastructure,
  onOpenApkModal,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  const [appDrawerOpen, setAppDrawerOpen] = useState(false);
  const [reconnectModalOpen, setReconnectModalOpen] = useState(false);
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(70);
  const [volumeHudVisible, setVolumeHudVisible] = useState(false);
  const volumeTimerRef = useRef<NodeJS.Timeout | null>(null);

  const lifecycleState = deviceService.getLifecycleState();
  const instance = deviceService.getInstance();
  const stageDetails = deviceService.getStageDetails();

  // Show Volume HUD briefly when hardware volume buttons are clicked
  const handleVolumeChange = (delta: number, keycode: number) => {
    onSendKeyEvent(keycode);
    setVolumeLevel((prev) => Math.min(100, Math.max(0, prev + delta)));
    setVolumeHudVisible(true);
    if (volumeTimerRef.current) clearTimeout(volumeTimerRef.current);
    volumeTimerRef.current = setTimeout(() => setVolumeHudVisible(false), 2000);
  };

  const handlePowerClick = () => {
    onSendKeyEvent(26); // KEYCODE_POWER
  };

  const handleManualReconnect = () => {
    setReconnectModalOpen(true);
  };

  const handleAutoStart = async () => {
    const res = await deviceService.triggerAutoStartup();
    if (!res.success) {
      setProviderModalOpen(true);
    }
  };



  const isBootingOrConnecting =
    isConnecting ||
    lifecycleState === 'INITIALIZING' ||
    lifecycleState === 'CHECKING_INSTANCE' ||
    lifecycleState === 'PROVISIONING' ||
    lifecycleState === 'STARTING_ANDROID' ||
    lifecycleState === 'WAITING_FOR_BOOT' ||
    lifecycleState === 'VERIFYING_ANDROID' ||
    lifecycleState === 'CONNECTING_STREAM';

  return (
    <div className="relative flex items-center justify-center p-1 sm:p-4 select-none">
      {/* Physical Hardware Buttons on Right Rim */}
      <div className="hidden sm:flex flex-col gap-3 absolute -right-3 top-28 z-20">
        {/* Hardware Volume Up (KEYCODE_VOLUME_UP = 24) */}
        <button
          onClick={() => handleVolumeChange(10, 24)}
          className="w-1.5 h-10 rounded-r-md bg-slate-700 hover:bg-slate-600 active:w-1 transition-all"
          title="Hardware Volume Up (ADB 24)"
          aria-label="Volume Up"
        />
        {/* Hardware Volume Down (KEYCODE_VOLUME_DOWN = 25) */}
        <button
          onClick={() => handleVolumeChange(-10, 25)}
          className="w-1.5 h-10 rounded-r-md bg-slate-700 hover:bg-slate-600 active:w-1 transition-all"
          title="Hardware Volume Down (ADB 25)"
          aria-label="Volume Down"
        />
        {/* Hardware Power Button (KEYCODE_POWER = 26) */}
        <button
          onClick={handlePowerClick}
          className="w-1.5 h-14 rounded-r-md bg-slate-600 hover:bg-slate-500 active:w-1 transition-all mt-4"
          title="Hardware Power (ADB 26)"
          aria-label="Power"
        />
      </div>

      {/* Main Smartphone Chassis */}
      <div
        ref={containerRef}
        style={{
          width: isLandscape ? '760px' : '390px',
          height: isLandscape ? '390px' : '780px',
        }}
        className="relative overflow-hidden rounded-[44px] border-[10px] border-slate-900 bg-black shadow-2xl ring-1 ring-slate-800 flex flex-col transition-all duration-300 max-w-[98vw] max-h-[92vh]"
      >
        {/* Top Camera Punch-Hole Bezel */}
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-40 w-4 h-4 rounded-full bg-black border border-slate-800 flex items-center justify-center pointer-events-none">
          <div className="w-1.5 h-1.5 rounded-full bg-blue-950/90" />
        </div>

        {/* Real Android Status Bar */}
        <StatusBar
          deviceOnline={deviceOnline}
          batteryLevel={device?.batteryLevel || 94}
          batteryCharging={device?.batteryCharging || false}
          onOpenQuickSettings={() => setQuickSettingsOpen(!quickSettingsOpen)}
        />

        {/* Quick Settings Pull-Down Panel */}
        <QuickSettingsPanel
          isOpen={quickSettingsOpen}
          onClose={() => setQuickSettingsOpen(false)}
          isLandscape={isLandscape}
          onToggleRotate={onToggleRotate}
        />

        {/* Real-time Hardware Volume HUD Overlay */}
        {volumeHudVisible && (
          <div className="absolute right-4 top-14 z-40 p-2 rounded-2xl bg-black/85 backdrop-blur-md border border-slate-800 text-white flex flex-col items-center gap-1.5 animate-fade-in shadow-xl">
            {volumeLevel === 0 ? (
              <VolumeX className="w-4 h-4 text-red-400" />
            ) : volumeLevel < 50 ? (
              <Volume1 className="w-4 h-4 text-indigo-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-indigo-400" />
            )}
            <div className="h-20 w-2 bg-slate-800 rounded-full overflow-hidden flex flex-col justify-end">
              <div
                style={{ height: `${volumeLevel}%` }}
                className="w-full bg-indigo-500 rounded-full transition-all duration-150"
              />
            </div>
            <span className="text-[9px] font-mono tabular-nums">{volumeLevel}%</span>
          </div>
        )}

        {/* Real Android Screen / Boot / Standby Display Area */}
        <div className="relative z-10 flex-1 overflow-hidden flex flex-col bg-slate-950">
          {/* 1. REAL ANDROID STREAM CANVAS (Shown whenever device is online) */}
          <RealAndroidStream
            deviceOnline={deviceOnline}
            device={device}
            onConnectTarget={onConnectTarget}
            isConnecting={isConnecting}
            connectionError={connectionError}
          />

          {/* 2. BOOT & CONNECTING PROGRESSION SPLASH SCREEN */}
          {!deviceOnline && isBootingOrConnecting && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-slate-950 via-slate-900 to-black text-white">
              <div className="w-16 h-16 rounded-3xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 mb-4 shadow-xl animate-pulse">
                <Smartphone className="w-8 h-8" />
              </div>

              <h2 className="text-sm font-bold tracking-tight text-white uppercase">
                FREE VIRTUAL MASTER
              </h2>
              <span className="text-[11px] text-indigo-300 font-medium mt-0.5">
                Starting Virtual Android Phone
              </span>

              {/* Progress bar */}
              <div className="w-full max-w-[220px] bg-slate-800 h-1.5 rounded-full overflow-hidden my-4">
                <div
                  style={{ width: `${instance?.progressPercent || 45}%` }}
                  className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 rounded-full transition-all duration-500 animate-pulse"
                />
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-300 font-mono">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                <span>{stageDetails || 'Initializing system services...'}</span>
              </div>
            </div>
          )}

          {/* 3. VIRTUAL PHONE STANDBY WORKSPACE (Truthful & non-intrusive) */}
          {!deviceOnline && !isBootingOrConnecting && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-between p-6 text-center bg-gradient-to-b from-slate-950 via-slate-900 to-black text-white">
              {/* Top Section */}
              <div className="flex flex-col items-center pt-8">
                <div className="w-14 h-14 rounded-3xl bg-indigo-950/80 border border-indigo-700/50 flex items-center justify-center text-indigo-400 mb-3 shadow-lg">
                  <Smartphone className="w-7 h-7" />
                </div>
                <h2 className="text-base font-bold text-white tracking-tight">
                  Virtual Android Phone
                </h2>
                <span className="text-[11px] text-slate-400 mt-1 max-w-[260px] leading-relaxed">
                  Workspace is initialized and waiting for active Android runtime.
                </span>
              </div>

              {/* Middle Action Hub */}
              <div className="w-full max-w-[280px] space-y-2.5">
                <button
                  onClick={handleAutoStart}
                  className="w-full py-2.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-lg"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>1-Click Auto Start Android</span>
                </button>

                <button
                  onClick={handleManualReconnect}
                  className="w-full py-2.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-98 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-md"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Check & Reconnect Instance</span>
                </button>

                <button
                  onClick={() => setProviderModalOpen(true)}
                  className="w-full py-2.5 px-4 rounded-2xl bg-slate-900 hover:bg-slate-850 border border-slate-800 text-slate-200 font-medium text-xs flex items-center justify-center gap-2 transition-all"
                >
                  <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Hosting Provider Setup</span>
                </button>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => setAppDrawerOpen(true)}
                    className="flex-1 py-2 px-3 rounded-xl bg-slate-900/80 hover:bg-slate-850 border border-slate-800/80 text-slate-300 text-[11px] flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Grid className="w-3 h-3 text-indigo-400" />
                    <span>View Apps</span>
                  </button>

                  <button
                    onClick={onOpenInfrastructure}
                    className="flex-1 py-2 px-3 rounded-xl bg-slate-900/80 hover:bg-slate-850 border border-slate-800/80 text-slate-300 text-[11px] flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Server className="w-3 h-3 text-indigo-400" />
                    <span>Settings</span>
                  </button>
                </div>
              </div>

              {/* Bottom Quick Info */}
              <div className="pb-2 text-[10px] text-slate-500">
                Session ID: {deviceService.getSessionId().substring(0, 14)}...
              </div>
            </div>
          )}

          {/* Quick App Launcher Bar at Bottom (shown when device is ready) */}
          {deviceOnline && (
            <div className="absolute bottom-2 inset-x-4 z-20 flex items-center justify-center">
              <button
                onClick={() => setAppDrawerOpen(true)}
                className="px-4 py-1.5 rounded-full bg-slate-900/80 backdrop-blur-md border border-slate-700/60 text-slate-200 hover:text-white text-xs flex items-center gap-1.5 shadow-lg active:scale-95 transition-all"
              >
                <Grid className="w-3.5 h-3.5 text-indigo-400" />
                <span className="text-[11px] font-medium">Apps</span>
              </button>
            </div>
          )}
        </div>

        {/* Real Android 3-Button Navigation Bar */}
        <AndroidNavigationBar
          deviceOnline={deviceOnline}
          onSendKeyEvent={onSendKeyEvent}
        />

        {/* Android App Drawer Modal */}
        <AppDrawer
          isOpen={appDrawerOpen}
          onClose={() => setAppDrawerOpen(false)}
          deviceOnline={deviceOnline}
          onOpenApkModal={onOpenApkModal}
          onOpenReconnect={() => setReconnectModalOpen(true)}
        />

        {/* 6-Point Reconnect & Health Diagnostics Modal */}
        <ReconnectModal
          isOpen={reconnectModalOpen}
          onClose={() => setReconnectModalOpen(false)}
          onOpenWizard={onOpenInfrastructure}
          onOpenProviderManager={() => {
            setReconnectModalOpen(false);
            setProviderModalOpen(true);
          }}
        />


        {/* Real Android Hosting Provider Architecture Modal */}
        <ProviderManagerModal
          isOpen={providerModalOpen}
          onClose={() => setProviderModalOpen(false)}
        />
      </div>
    </div>
  );
};


