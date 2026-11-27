/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Wifi, Signal, BatteryCharging, Battery, Bluetooth, ChevronDown } from 'lucide-react';

interface StatusBarProps {
  deviceOnline: boolean;
  batteryLevel?: number;
  batteryCharging?: boolean;
  onOpenQuickSettings?: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  deviceOnline,
  batteryLevel = 94,
  batteryCharging = false,
  onOpenQuickSettings,
}) => {
  const [currentTime, setCurrentTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div
      onClick={onOpenQuickSettings}
      className="relative z-30 h-7 w-full px-4 flex items-center justify-between bg-black/90 text-white select-none text-xs font-medium cursor-pointer hover:bg-black transition-colors"
      title="Tap to pull down Quick Settings"
    >
      {/* Left: Clock & Notifications */}
      <div className="flex items-center gap-1.5 min-w-[50px]">
        <span className="font-semibold tracking-tight tabular-nums text-[11px]">{currentTime || '12:00'}</span>
        {deviceOnline && (
          <span className="text-[10px] text-emerald-400 font-mono tracking-tighter ml-1">5G</span>
        )}
      </div>

      {/* Center: Subtle Drop Indicator */}
      <div className="flex items-center justify-center opacity-40 hover:opacity-100 transition-opacity">
        <div className="w-8 h-1 rounded-full bg-white/40" />
      </div>

      {/* Right: Telemetry & Battery */}
      <div className="flex items-center gap-2 min-w-[50px] justify-end">
        <Bluetooth className="w-3 h-3 text-slate-300 opacity-80" />
        <Wifi className="w-3.5 h-3.5 text-white" />
        <Signal className="w-3 h-3 text-white" />

        <div className="flex items-center gap-0.5">
          <span className="text-[10px] tabular-nums font-mono text-slate-200">
            {batteryLevel}%
          </span>
          {batteryCharging ? (
            <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Battery className="w-3.5 h-3.5 text-white" />
          )}
        </div>
      </div>
    </div>
  );
};
