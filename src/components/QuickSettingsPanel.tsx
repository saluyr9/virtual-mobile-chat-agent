/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Wifi,
  Bluetooth,
  RotateCw,
  Moon,
  Sun,
  Flashlight,
  Plane,
  BellOff,
  BatteryCharging,
  Sliders,
  Settings,
  ChevronUp,
} from 'lucide-react';
import { deviceService } from '../services/deviceService';

interface QuickSettingsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  isLandscape: boolean;
  onToggleRotate: () => void;
}

export const QuickSettingsPanel: React.FC<QuickSettingsPanelProps> = ({
  isOpen,
  onClose,
  isLandscape,
  onToggleRotate,
}) => {
  const [wifiEnabled, setWifiEnabled] = useState(true);
  const [bluetoothEnabled, setBluetoothEnabled] = useState(true);
  const [darkMode, setDarkMode] = useState(true);
  const [flashlight, setFlashlight] = useState(false);
  const [airplaneMode, setAirplaneMode] = useState(false);
  const [dnd, setDnd] = useState(false);
  const [batterySaver, setBatterySaver] = useState(false);
  const [brightness, setBrightness] = useState(85);

  if (!isOpen) return null;

  const handleLaunchSettings = async () => {
    await deviceService.launchApp({
      packageName: 'com.android.settings',
      activity: 'com.android.settings.Settings',
    });
    onClose();
  };

  const currentDate = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="absolute inset-x-0 top-0 z-40 bg-slate-950/95 backdrop-blur-xl border-b border-slate-800 text-white p-4 shadow-2xl transition-all duration-300 flex flex-col rounded-t-[30px]">
      {/* Header with Date and System Icons */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
        <div>
          <span className="text-xs font-semibold text-slate-300">{currentDate}</span>
          <p className="text-[10px] text-slate-400">Android Quick Controls</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleLaunchSettings}
            className="p-2 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors"
            title="Open Android Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors"
            title="Collapse Panel"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Brightness Slider */}
      <div className="py-3 flex items-center gap-3">
        <Sun className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="range"
          min="10"
          max="100"
          value={brightness}
          onChange={(e) => setBrightness(Number(e.target.value))}
          className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
        />
        <span className="text-[10px] font-mono text-slate-400 w-8 text-right">{brightness}%</span>
      </div>

      {/* 2x4 Quick Toggle Grid */}
      <div className="grid grid-cols-2 gap-2 pt-1 pb-3">
        {/* WiFi */}
        <button
          onClick={() => setWifiEnabled(!wifiEnabled)}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            wifiEnabled
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <Wifi className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Internet</span>
            <span className="text-[10px] opacity-80">{wifiEnabled ? 'Connected' : 'Off'}</span>
          </div>
        </button>

        {/* Bluetooth */}
        <button
          onClick={() => setBluetoothEnabled(!bluetoothEnabled)}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            bluetoothEnabled
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <Bluetooth className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Bluetooth</span>
            <span className="text-[10px] opacity-80">{bluetoothEnabled ? 'Active' : 'Off'}</span>
          </div>
        </button>

        {/* Auto-rotate */}
        <button
          onClick={onToggleRotate}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            isLandscape
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <RotateCw className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Auto-rotate</span>
            <span className="text-[10px] opacity-80">{isLandscape ? 'Landscape' : 'Portrait'}</span>
          </div>
        </button>

        {/* Dark Theme */}
        <button
          onClick={() => setDarkMode(!darkMode)}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            darkMode
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <Moon className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Dark theme</span>
            <span className="text-[10px] opacity-80">{darkMode ? 'On' : 'Off'}</span>
          </div>
        </button>

        {/* Flashlight */}
        <button
          onClick={() => setFlashlight(!flashlight)}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            flashlight
              ? 'bg-amber-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <Flashlight className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Flashlight</span>
            <span className="text-[10px] opacity-80">{flashlight ? 'On' : 'Off'}</span>
          </div>
        </button>

        {/* Airplane Mode */}
        <button
          onClick={() => setAirplaneMode(!airplaneMode)}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            airplaneMode
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <Plane className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Airplane mode</span>
            <span className="text-[10px] opacity-80">{airplaneMode ? 'Active' : 'Off'}</span>
          </div>
        </button>

        {/* Do Not Disturb */}
        <button
          onClick={() => setDnd(!dnd)}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            dnd
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <BellOff className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Do not disturb</span>
            <span className="text-[10px] opacity-80">{dnd ? 'Priority only' : 'Off'}</span>
          </div>
        </button>

        {/* Battery Saver */}
        <button
          onClick={() => setBatterySaver(!batterySaver)}
          className={`flex items-center gap-2.5 p-2.5 rounded-2xl text-left transition-all ${
            batterySaver
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-slate-900 text-slate-400 hover:bg-slate-850'
          }`}
        >
          <BatteryCharging className="w-4 h-4" />
          <div className="leading-tight">
            <span className="block text-xs font-semibold">Battery Saver</span>
            <span className="text-[10px] opacity-80">{batterySaver ? 'Active' : 'Standard'}</span>
          </div>
        </button>
      </div>

      {/* Pull-up handle */}
      <div
        onClick={onClose}
        className="pt-2 pb-1 flex items-center justify-center cursor-pointer opacity-60 hover:opacity-100"
      >
        <div className="w-12 h-1 bg-slate-600 rounded-full" />
      </div>
    </div>
  );
};
