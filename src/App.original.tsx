/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { deviceService } from './services/deviceService';
import { ControlToolbar } from './components/ControlToolbar';
import { PhoneFrame } from './components/PhoneFrame';
import { ApkInstallerModal } from './components/ApkInstallerModal';
import { FileManagerModal } from './components/FileManagerModal';
import { AdbTerminalModal } from './components/AdbTerminalModal';
import { DiagnosticsModal } from './components/DiagnosticsModal';
import { InfrastructureModal } from './components/InfrastructureModal';
import { MobileWizardModal } from './components/MobileWizardModal';
import { ProviderManagerModal } from './components/ProviderManagerModal';

export default function App() {
  const [, setTick] = useState(0);
  const [isLandscape, setIsLandscape] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Modals
  const [apkModalOpen, setApkModalOpen] = useState(false);
  const [fileModalOpen, setFileModalOpen] = useState(false);
  const [adbModalOpen, setAdbModalOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [infrastructureOpen, setInfrastructureOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [providerManagerOpen, setProviderManagerOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = deviceService.subscribe(() => {
      setTick((t) => t + 1);
    });
    return () => unsubscribe();
  }, []);

  const activeDevice = deviceService.getActiveDevice();
  const deviceOnline = deviceService.isOnline();
  const { isConnecting, error: connectionError } = deviceService.getConnectingStatus();
  const pairingInfo = deviceService.getPairingInfo();

  // Keyboard navigation for physical keyboard (Escape = Back, Home = Home)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'Escape') {
        deviceService.sendKeyEvent(4); // KEYCODE_BACK
      } else if (e.key === 'Home') {
        deviceService.sendKeyEvent(3); // KEYCODE_HOME
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleTakeScreenshot = () => {
    if (!deviceOnline || !activeDevice) return;
    const screencapUrl = `/api/adb/screencap?deviceId=${encodeURIComponent(activeDevice.id)}`;
    const link = document.createElement('a');
    link.href = screencapUrl;
    link.download = `android_screenshot_${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleRebootDevice = async () => {
    if (!deviceOnline || !activeDevice) return;
    try {
      await fetch('/api/adb/shell', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: 'reboot', deviceId: activeDevice.id }),
      });
      setTimeout(() => deviceService.refreshDevices(), 2000);
    } catch {}
  };

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-950 text-slate-100 overflow-hidden font-sans select-none">
      {/* Top Mobile/Desktop Control Bar */}
      <ControlToolbar
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        isLandscape={isLandscape}
        onToggleRotate={() => setIsLandscape(!isLandscape)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenApkModal={() => setApkModalOpen(true)}
        onOpenFileModal={() => setFileModalOpen(true)}
        onOpenAdbModal={() => setAdbModalOpen(true)}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        onOpenWizard={() => setWizardOpen(true)}
        onOpenInfrastructure={() => setInfrastructureOpen(true)}
        onOpenProviderManager={() => setProviderManagerOpen(true)}
        onTakeScreenshot={handleTakeScreenshot}
        onRebootDevice={handleRebootDevice}
      />

      {/* Main Viewport Container */}
      <main className="flex-1 flex items-center justify-center p-1 sm:p-4 overflow-hidden bg-gradient-to-b from-slate-950 via-slate-900/60 to-slate-950 relative">
        <PhoneFrame
          deviceOnline={deviceOnline}
          device={activeDevice}
          isLandscape={isLandscape}
          onToggleRotate={() => setIsLandscape(!isLandscape)}
          onConnectTarget={(host, port) => deviceService.connectTarget(host, port).then(() => {})}
          isConnecting={isConnecting}
          connectionError={connectionError}
          onSendKeyEvent={(k) => deviceService.sendKeyEvent(k)}
          onOpenInfrastructure={() => setInfrastructureOpen(true)}
          onOpenApkModal={() => setApkModalOpen(true)}
        />
      </main>

      {/* Real ADB Modals */}
      <ApkInstallerModal
        isOpen={apkModalOpen}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        onClose={() => setApkModalOpen(false)}
      />

      <FileManagerModal
        isOpen={fileModalOpen}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        onClose={() => setFileModalOpen(false)}
      />

      <AdbTerminalModal
        isOpen={adbModalOpen}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        onClose={() => setAdbModalOpen(false)}
        onRefreshDevices={() => deviceService.refreshDevices()}
      />

      <DiagnosticsModal
        isOpen={diagnosticsOpen}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        onClose={() => setDiagnosticsOpen(false)}
      />

      <InfrastructureModal
        isOpen={infrastructureOpen}
        onClose={() => setInfrastructureOpen(false)}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        onOpenWizard={() => {
          setInfrastructureOpen(false);
          setWizardOpen(true);
        }}
      />

      <MobileWizardModal
        isOpen={wizardOpen}
        onClose={() => setWizardOpen(false)}
        controllerUrl={pairingInfo.webControllerUrl}
        pairingToken={pairingInfo.token}
      />

      <ProviderManagerModal
        isOpen={providerManagerOpen}
        onClose={() => setProviderManagerOpen(false)}
        onAutoStartSuccess={() => {
          deviceService.refreshDevices();
        }}
      />
    </div>
  );
}
