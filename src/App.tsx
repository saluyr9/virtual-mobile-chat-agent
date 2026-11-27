/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { deviceService } from './services/deviceService';
import { authService, UserProfile } from './services/authService';

// Modals from Original Free Virtual Master
import { ApkInstallerModal } from './components/ApkInstallerModal';
import { FileManagerModal } from './components/FileManagerModal';
import { AdbTerminalModal } from './components/AdbTerminalModal';
import { DiagnosticsModal } from './components/DiagnosticsModal';
import { InfrastructureModal } from './components/InfrastructureModal';
import { MobileWizardModal } from './components/MobileWizardModal';
import { ProviderManagerModal } from './components/ProviderManagerModal';
import { ReconnectModal } from './components/ReconnectModal';
import { PipelineTestModal } from './components/PipelineTestModal';
import { AuthModal } from './components/AuthModal';
import { UserManagementModal } from './components/UserManagementModal';

// Unified Workspaces
import { OverviewWorkspace } from './components/workspaces/OverviewWorkspace';
import { PhonesWorkspace } from './components/workspaces/PhonesWorkspace';
import { PhoneWorkspace } from './components/workspaces/PhoneWorkspace';
import { GroupsWorkspace } from './components/workspaces/GroupsWorkspace';
import { ServersWorkspace } from './components/workspaces/ServersWorkspace';
import { NetworksWorkspace } from './components/workspaces/NetworksWorkspace';
import { AIWorkspace } from './components/workspaces/AIWorkspace';
import { WorkflowsWorkspace } from './components/workspaces/WorkflowsWorkspace';
import { HealthRecoveryWorkspace } from './components/workspaces/HealthRecoveryWorkspace';
import { BackupsWorkspace } from './components/workspaces/BackupsWorkspace';
import { AuditWorkspace } from './components/workspaces/AuditWorkspace';
import { SettingsWorkspace } from './components/workspaces/SettingsWorkspace';

import {
  Smartphone,
  Layers,
  Server,
  Globe,
  Zap,
  Activity,
  HardDrive,
  FileText,
  Settings,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Square,
  RefreshCw,
  LogOut,
  Upload,
  FolderOpen,
  Terminal,
  Play,
  RotateCw,
  Bell,
  Menu,
  X,
  ShieldCheck,
  Shield,
  Users,
} from 'lucide-react';

export default function App() {
  const [, setTick] = useState(0);
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLandscape, setIsLandscape] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Authentication State
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(authService.getCurrentUser());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);

  // Modals state
  const [apkModalOpen, setApkModalOpen] = useState(false);
  const [fileModalOpen, setFileModalOpen] = useState(false);
  const [adbModalOpen, setAdbModalOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [infrastructureOpen, setInfrastructureOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [providerManagerOpen, setProviderManagerOpen] = useState(false);
  const [reconnectOpen, setReconnectOpen] = useState(false);
  const [pipelineTestOpen, setPipelineTestOpen] = useState(false);

  // Platform Data
  const [phones, setPhones] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [networks, setNetworks] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [fleetMetrics, setFleetMetrics] = useState<any | null>(null);
  const [healthSummary, setHealthSummary] = useState<any | null>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [selectedPhoneIds, setSelectedPhoneIds] = useState<string[]>([]);
  const [focusedPhone, setFocusedPhone] = useState<any | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Subscribe to deviceService for hardware state changes
  useEffect(() => {
    const unsubscribe = deviceService.subscribe(() => {
      setTick((t) => t + 1);
    });
    return () => unsubscribe();
  }, []);

  // Fetch all fleet & platform data with Bearer token authentication
  const refreshPlatformData = useCallback(async () => {
    const authHeaders = authService.getAuthHeaders();
    if (!authService.isAuthenticated()) return;

    try {
      const [phRes, grRes, tkRes, fmRes, hsRes, netRes, accRes, lgRes, auRes] = await Promise.all([
        fetch('/api/phones?limit=200', { headers: authHeaders }).catch(() => null),
        fetch('/api/groups', { headers: authHeaders }).catch(() => null),
        fetch('/api/tasks', { headers: authHeaders }).catch(() => null),
        fetch('/api/fleet/metrics', { headers: authHeaders }).catch(() => null),
        fetch('/api/phones/health-summary', { headers: authHeaders }).catch(() => null),
        fetch('/api/networks', { headers: authHeaders }).catch(() => null),
        fetch('/api/accounts', { headers: authHeaders }).catch(() => null),
        fetch('/api/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: '{}',
        }).catch(() => null),
        fetch('/api/audit', { headers: authHeaders }).catch(() => null),
      ]);

      if (phRes?.status === 401 || grRes?.status === 401) {
        setAuthModalOpen(true);
        return;
      }

      if (phRes && phRes.ok) {
        const phData = await phRes.json();
        setPhones(Array.isArray(phData) ? phData : phData.phones || []);
      }
      if (grRes && grRes.ok) {
        const grData = await grRes.json();
        setGroups(Array.isArray(grData) ? grData : []);
      }
      if (tkRes && tkRes.ok) {
        const tkData = await tkRes.json();
        setTasks(Array.isArray(tkData) ? tkData : tkData.tasks || []);
      }
      if (fmRes && fmRes.ok) {
        const fmData = await fmRes.json();
        setFleetMetrics(fmData);
      }
      if (hsRes && hsRes.ok) {
        const hsData = await hsRes.json();
        setHealthSummary(hsData);
      }
      if (netRes && netRes.ok) {
        const netData = await netRes.json();
        setNetworks(Array.isArray(netData) ? netData : []);
      }
      if (accRes && accRes.ok) {
        const accData = await accRes.json();
        setAccounts(Array.isArray(accData) ? accData : []);
      }
      if (lgRes && lgRes.ok) {
        const lgData = await lgRes.json();
        setLogs(Array.isArray(lgData) ? lgData : []);
      }
      if (auRes && auRes.ok) {
        const auData = await auRes.json();
        setAuditLogs(Array.isArray(auData) ? auData : []);
      }
    } catch (err: any) {
      console.warn('[App] Platform refresh warning:', err.message);
    }
  }, []);

  // Check setup status and authentication on mount
  useEffect(() => {
    const initAuth = async () => {
      try {
        const setup = await authService.getSetupStatus();
        setRequiresSetup(setup.requiresSetup);
        if (setup.requiresSetup) {
          setAuthModalOpen(true);
          return;
        }

        if (!authService.isAuthenticated()) {
          setAuthModalOpen(true);
          return;
        }

        const me = await authService.checkMe();
        if (!me) {
          setAuthModalOpen(true);
        } else {
          setCurrentUser(me);
          refreshPlatformData();
        }
      } catch {
        setAuthModalOpen(true);
      }
    };

    initAuth();

    const unsub = authService.subscribe((u) => {
      setCurrentUser(u);
      if (!u) {
        setAuthModalOpen(true);
      }
    });
    return () => unsub();
  }, [refreshPlatformData]);

  // Periodic poll
  useEffect(() => {
    if (!currentUser) return;
    const interval = setInterval(refreshPlatformData, 6000);
    return () => clearInterval(interval);
  }, [currentUser, refreshPlatformData]);

  const activeDevice = deviceService.getActiveDevice();
  const deviceOnline = deviceService.isOnline();
  const pairingInfo = deviceService.getPairingInfo();

  // Fullscreen Toggle
  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // Emergency Stop All
  const handleStopAll = async () => {
    if (!confirm('EMERGENCY HALT: Are you sure you want to cancel all queued tasks across the fleet?')) {
      return;
    }
    try {
      const res = await fetch('/api/stop-all', {
        method: 'POST',
        headers: authService.getAuthHeaders(),
      });
      const data = await res.json();
      showToast(`Halt executed: ${data.cancelled || 0} tasks cancelled`);
      refreshPlatformData();
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    }
  };

  // Virtual Phone Actions
  const handlePhoneAction = async (id: string, action: 'start' | 'stop' | 'restart' | 'reset') => {
    try {
      await fetch(`/api/phones/${id}/${action}`, {
        method: 'POST',
        headers: authService.getAuthHeaders(),
      });
      showToast(`Phone ${action} issued`);
      setTimeout(refreshPlatformData, 1200);
    } catch (err: any) {
      showToast(`Action failed: ${err.message}`);
    }
  };

  const handleDeletePhone = async (id: string, name: string) => {
    if (!confirm(`Delete virtual phone "${name}"? This removes its configuration and container state.`)) {
      return;
    }
    try {
      await fetch(`/api/phones/${id}`, {
        method: 'DELETE',
        headers: authService.getAuthHeaders(),
      });
      showToast(`Phone "${name}" deleted`);
      setSelectedPhoneIds((prev) => prev.filter((x) => x !== id));
      refreshPlatformData();
    } catch (err: any) {
      showToast(`Deletion failed: ${err.message}`);
    }
  };

  const handleBulkPhoneAction = async (op: 'start' | 'stop' | 'restart' | 'delete') => {
    if (selectedPhoneIds.length === 0) return;
    if (op === 'delete' && !confirm(`Delete all ${selectedPhoneIds.length} selected phones? This cannot be undone.`)) {
      return;
    }
    try {
      const res = await fetch('/api/phones/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
        body: JSON.stringify({ op, ids: selectedPhoneIds }),
      });
      const data = await res.json();
      showToast(`Bulk ${op}: ${data.ok} of ${selectedPhoneIds.length} succeeded`);
      if (op === 'delete') setSelectedPhoneIds([]);
      refreshPlatformData();
    } catch (err: any) {
      showToast(`Bulk action failed: ${err.message}`);
    }
  };

  const handleCheckPhoneHealth = async (id: string) => {
    try {
      const res = await fetch(`/api/phones/${id}/health`, {
        method: 'POST',
        headers: authService.getAuthHeaders(),
      });
      const data = await res.json();
      showToast(data.reachable ? 'Connection probe: Reachable (sys.boot_completed=1)' : 'Connection probe: Device unreachable');
      refreshPlatformData();
    } catch (err: any) {
      showToast(`Probe error: ${err.message}`);
    }
  };

  const handleCreatePhone = async (config: any) => {
    const res = await fetch('/api/phones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
      body: JSON.stringify(config),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create virtual phone');
    }
    showToast(`Virtual phone "${config.name}" created`);
    refreshPlatformData();
  };

  // Group Actions
  const handleCreateGroup = async (name: string, phoneIds: string[]) => {
    const res = await fetch('/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
      body: JSON.stringify({ name, phoneIds }),
    });
    if (!res.ok) throw new Error('Failed to create group');
    showToast(`Group "${name}" created`);
    refreshPlatformData();
  };

  const handleRunGroup = async (groupId: string, op: 'start' | 'stop' | 'restart') => {
    const res = await fetch(`/api/groups/${groupId}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
      body: JSON.stringify({ op }),
    });
    const data = await res.json();
    showToast(`Group ${op}: ${data.ok || 0} succeeded, ${data.failed?.length || 0} failed`);
    refreshPlatformData();
  };

  const handleDeleteGroup = async (groupId: string, name: string) => {
    if (!confirm(`Delete group "${name}"? Virtual phones are not affected.`)) return;
    await fetch(`/api/groups/${groupId}`, {
      method: 'DELETE',
      headers: authService.getAuthHeaders(),
    });
    showToast(`Group "${name}" deleted`);
    refreshPlatformData();
  };

  const handleUpdateGroup = async (groupId: string, name: string, phoneIds: string[]) => {
    await fetch(`/api/groups/${groupId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
      body: JSON.stringify({ name, phoneIds }),
    });
    showToast(`Group "${name}" updated`);
    refreshPlatformData();
  };

  // Task Actions
  const handleTaskAction = async (id: string, action: string) => {
    const endpoint = action === 'cancel' ? `/api/tasks/${id}/cancel` : `/api/tasks/${id}/${action}`;
    await fetch(endpoint, {
      method: 'POST',
      headers: authService.getAuthHeaders(),
    });
    showToast(`Task ${action} issued`);
    refreshPlatformData();
  };

  // Scheduler Controls
  const handlePauseScheduler = async () => {
    await fetch('/api/scheduler/pause', {
      method: 'POST',
      headers: authService.getAuthHeaders(),
    });
    showToast('Task queue paused');
  };

  const handleResumeScheduler = async () => {
    await fetch('/api/scheduler/resume', {
      method: 'POST',
      headers: authService.getAuthHeaders(),
    });
    showToast('Task queue resumed');
  };

  const handleResumeAfterStopAll = async () => {
    await fetch('/api/accept-resume', {
      method: 'POST',
      headers: authService.getAuthHeaders(),
    });
    showToast('Fleet scheduler accepting new tasks');
  };

  // Network Actions
  const handleCreateNetwork = async (data: any) => {
    const res = await fetch('/api/networks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Failed to create network profile');
    showToast(`Network profile "${data.name}" created`);
    refreshPlatformData();
  };

  const handleAssignNetwork = async (networkId: string, phoneId: string | null) => {
    await fetch(`/api/networks/${networkId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
      body: JSON.stringify({ phoneId }),
    });
    showToast('Network routing profile assigned');
    refreshPlatformData();
  };

  const handleCheckNetwork = async (networkId: string) => {
    const res = await fetch(`/api/networks/${networkId}/check`, {
      method: 'POST',
      headers: authService.getAuthHeaders(),
    });
    return await res.json();
  };

  // Open focused phone workspace
  const handleOpenPhoneWorkspace = (phone: any) => {
    setFocusedPhone(phone);
    setActiveTab('phone-workspace');
  };

  const handleLogout = async () => {
    await authService.logout();
    setCurrentUser(null);
    setAuthModalOpen(true);
    showToast('Signed out of AI Phone Hub');
  };

  const navItems = [
    { id: 'overview', label: 'Fleet Overview', icon: LayoutDashboard },
    { id: 'phones', label: 'Virtual Phones', icon: Smartphone, badge: phones.length },
    { id: 'groups', label: 'Device Groups', icon: Layers, badge: groups.length },
    { id: 'servers', label: 'Infrastructure & Hosts', icon: Server },
    { id: 'networks', label: 'WireGuard & Networks', icon: Globe },
    { id: 'ai', label: 'AI Task Planner', icon: Zap },
    { id: 'tasks', label: 'Active Workflows', icon: Activity, badge: tasks.filter((t) => t.status === 'running' || t.status === 'queued').length },
    { id: 'health', label: 'Health & Recovery', icon: ShieldCheck },
    { id: 'backups', label: 'Disaster Recovery', icon: HardDrive },
    { id: 'audit', label: 'Security & Audit Logs', icon: FileText },
    { id: 'settings', label: 'Platform Settings', icon: Settings },
  ];

  return (
    <div className="flex h-screen w-screen bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900/90 backdrop-blur-md border border-indigo-500/40 text-xs font-semibold text-white shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Unified Left Sidebar */}
      <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col shrink-0 hidden lg:flex">
        {/* Brand Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-blue-500 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold text-white tracking-tight">AI PHONE HUB</h1>
              <span className="text-[10px] text-indigo-400 font-mono tracking-wider">VIRTUAL ANDROID CLOUD</span>
            </div>
          </div>
        </div>

        {/* Navigation Menu */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-indigo-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quick Tools Tray */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/40">
          <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2 px-1">
            Hardware Tools
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              onClick={() => setApkModalOpen(true)}
              className="p-1.5 text-center bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 rounded-lg text-[10px] transition"
              title="Install APK"
            >
              APK
            </button>
            <button
              onClick={() => setFileModalOpen(true)}
              className="p-1.5 text-center bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 rounded-lg text-[10px] transition"
              title="File Manager"
            >
              Files
            </button>
            <button
              onClick={() => setAdbModalOpen(true)}
              className="p-1.5 text-center bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 rounded-lg text-[10px] transition"
              title="ADB Terminal"
            >
              ADB
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header Bar */}
        <header className="h-16 px-5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0 z-10">
          <div className="flex items-center gap-3">
            {/* Mobile menu toggle */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 text-slate-400 hover:text-white bg-slate-800 rounded-xl"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div>
              <h2 className="text-base font-bold text-white capitalize">
                {activeTab.replace('-', ' ')}
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Unified Cloud Controller</span>
                <span className="text-slate-600">·</span>
                <span className="font-mono text-[11px] text-indigo-400">{phones.length} Virtual Devices</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* User Account & Role Badge */}
            {currentUser && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700/60 text-xs">
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                    currentUser.role === 'owner'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      : currentUser.role === 'admin'
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                      : currentUser.role === 'operator'
                      ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                      : 'bg-slate-700/50 text-slate-300'
                  }`}
                >
                  {currentUser.role}
                </span>
                <span className="font-medium text-slate-200 hidden md:inline">{currentUser.email}</span>
              </div>
            )}

            {/* Users & Roles button for Owner / Admin */}
            {(currentUser?.role === 'owner' || currentUser?.role === 'admin') && (
              <button
                onClick={() => setUserModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white rounded-xl transition"
                title="Manage users and role-based permissions"
              >
                <Users className="w-3.5 h-3.5 text-indigo-400" />
                <span className="hidden md:inline">Users &amp; Roles</span>
              </button>
            )}

            <button
              onClick={handleStopAll}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-300 bg-rose-950/80 hover:bg-rose-900 border border-rose-800 rounded-xl shadow-sm transition"
              title="Emergency halt: abort all running tasks"
            >
              <Square className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Emergency</span> Stop All
            </button>

            <button
              onClick={() => setProviderManagerOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white rounded-xl transition"
            >
              <Server className="w-3.5 h-3.5 text-indigo-400" />
              <span className="hidden md:inline">Hosting</span> Providers
            </button>

            <button
              onClick={() => setInfrastructureOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white rounded-xl transition"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden md:inline">Server</span> Agent
            </button>

            <button
              onClick={handleToggleFullscreen}
              className="p-2 text-slate-400 hover:text-white bg-slate-800 rounded-xl transition"
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            {currentUser && (
              <button
                onClick={handleLogout}
                className="p-2 text-slate-400 hover:text-rose-400 bg-slate-800 rounded-xl transition"
                title="Sign out of AI Phone Hub"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden p-3 bg-slate-900 border-b border-slate-800 grid grid-cols-2 gap-2 animate-in slide-in-from-top-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-2 p-2.5 rounded-xl text-xs font-semibold ${
                    activeTab === item.id ? 'bg-indigo-600 text-white' : 'bg-slate-950 text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Main Workspace Body */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          {activeTab === 'overview' && (
            <OverviewWorkspace
              fleetMetrics={fleetMetrics}
              phones={phones}
              tasks={tasks}
              healthSummary={healthSummary}
              onNavigate={(tab) => setActiveTab(tab)}
              onOpenNewPhone={() => setActiveTab('phones')}
              onOpenNewTask={() => setActiveTab('ai')}
              onStopAll={handleStopAll}
              onRefresh={refreshPlatformData}
              activeDevice={activeDevice}
            />
          )}

          {activeTab === 'phone-workspace' && (
            <PhoneWorkspace
              phone={focusedPhone || phones[0]}
              deviceOnline={deviceOnline}
              activeDevice={activeDevice}
              isLandscape={isLandscape}
              onToggleRotate={() => setIsLandscape(!isLandscape)}
              onSendKeyEvent={(keycode) => deviceService.sendKeyEvent(keycode)}
              onOpenApkModal={() => setApkModalOpen(true)}
              onOpenFileModal={() => setFileModalOpen(true)}
              onOpenAdbModal={() => setAdbModalOpen(true)}
              onOpenDiagnostics={() => setDiagnosticsOpen(true)}
              onOpenInfrastructure={() => setInfrastructureOpen(true)}
              onBackToPhones={() => setActiveTab('phones')}
              onCheckHealth={handleCheckPhoneHealth}
              onPhoneAction={handlePhoneAction}
            />
          )}

          {activeTab === 'phones' && (
            <PhonesWorkspace
              phones={phones}
              selectedPhoneIds={selectedPhoneIds}
              onToggleSelect={(id) => {
                setSelectedPhoneIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                );
              }}
              onSelectAll={() => setSelectedPhoneIds(phones.map((p) => p.id))}
              onClearSelection={() => setSelectedPhoneIds([])}
              onSelectMatching={(filter) => {
                if (filter === 'all') setSelectedPhoneIds(phones.map((p) => p.id));
                else setSelectedPhoneIds(phones.filter((p) => p.status === filter).map((p) => p.id));
              }}
              onPhoneAction={handlePhoneAction}
              onDeletePhone={handleDeletePhone}
              onBulkAction={handleBulkPhoneAction}
              onCheckHealth={handleCheckPhoneHealth}
              onOpenPhoneWorkspace={handleOpenPhoneWorkspace}
              onCreatePhone={handleCreatePhone}
              onOpenNewTaskForSelected={() => setActiveTab('ai')}
            />
          )}

          {activeTab === 'groups' && (
            <GroupsWorkspace
              groups={groups}
              phones={phones}
              onCreateGroup={handleCreateGroup}
              onRunGroup={handleRunGroup}
              onDeleteGroup={handleDeleteGroup}
              onUpdateGroup={handleUpdateGroup}
              onOpenPhoneWorkspace={handleOpenPhoneWorkspace}
            />
          )}

          {activeTab === 'servers' && (
            <ServersWorkspace
              onOpenProviderModal={() => setProviderManagerOpen(true)}
              onOpenInfrastructureModal={() => setInfrastructureOpen(true)}
              pairingToken={pairingInfo?.token || ''}
            />
          )}

          {activeTab === 'networks' && (
            <NetworksWorkspace
              networks={networks}
              phones={phones}
              onCreateNetwork={handleCreateNetwork}
              onAssignNetwork={handleAssignNetwork}
              onCheckNetwork={handleCheckNetwork}
            />
          )}

          {activeTab === 'ai' && (
            <AIWorkspace
              phones={phones}
              selectedPhoneIds={selectedPhoneIds}
              onOpenPhoneWorkspace={handleOpenPhoneWorkspace}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'tasks' && (
            <WorkflowsWorkspace
              tasks={tasks}
              phones={phones}
              onPauseTask={(id) => handleTaskAction(id, 'pause')}
              onResumeTask={(id) => handleTaskAction(id, 'resume')}
              onRetryTask={(id) => handleTaskAction(id, 'retry')}
              onCancelTask={(id) => handleTaskAction(id, 'cancel')}
              onApproveTask={(id) => handleTaskAction(id, 'approve')}
              onPauseScheduler={handlePauseScheduler}
              onResumeScheduler={handleResumeScheduler}
              onResumeAfterStopAll={handleResumeAfterStopAll}
              onOpenNewTask={() => setActiveTab('ai')}
            />
          )}

          {activeTab === 'health' && (
            <HealthRecoveryWorkspace
              phones={phones}
              healthSummary={healthSummary}
              onCheckHealth={handleCheckPhoneHealth}
              onPhoneAction={handlePhoneAction}
            />
          )}

          {activeTab === 'backups' && <BackupsWorkspace phones={phones} />}

          {activeTab === 'audit' && (
            <AuditWorkspace logs={logs} auditLogs={auditLogs} onRefresh={refreshPlatformData} />
          )}

          {activeTab === 'settings' && (
            <SettingsWorkspace
              pairingToken={pairingInfo?.token || ''}
              onRegenerateToken={async () => {
                await deviceService.regeneratePairingToken();
                showToast('New server agent pairing token generated');
              }}
              onSignOut={handleLogout}
            />
          )}
        </main>
      </div>

      {/* ========================================================================= */}
      {/* ORIGINAL FREE VIRTUAL MASTER MODALS (Preserved with all features intact)   */}
      {/* ========================================================================= */}

      {/* 1. APK Installer Modal */}
      <ApkInstallerModal
        isOpen={apkModalOpen}
        onClose={() => setApkModalOpen(false)}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
      />

      {/* 2. File Manager Modal */}
      <FileManagerModal
        isOpen={fileModalOpen}
        onClose={() => setFileModalOpen(false)}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
      />

      {/* 3. ADB Terminal Modal */}
      <AdbTerminalModal
        isOpen={adbModalOpen}
        onClose={() => setAdbModalOpen(false)}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        onRefreshDevices={async () => {
          await deviceService.refreshDevices();
        }}
      />

      {/* 4. Diagnostics Modal */}
      <DiagnosticsModal
        isOpen={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
      />

      {/* 5. Infrastructure Modal */}
      <InfrastructureModal
        isOpen={infrastructureOpen}
        onClose={() => setInfrastructureOpen(false)}
        deviceOnline={deviceOnline}
        deviceId={activeDevice?.id || null}
        onOpenWizard={() => setWizardOpen(true)}
      />

      {/* 6. Mobile Wizard Modal */}
      <MobileWizardModal
        isOpen={wizardOpen}
        onClose={() => setWizardOpen(false)}
        controllerUrl={pairingInfo?.webControllerUrl || (typeof window !== 'undefined' ? window.location.origin : '')}
        pairingToken={pairingInfo?.token || ''}
      />

      {/* 7. Provider Manager Modal (Oracle Cloud ARM, Docker Remote, etc.) */}
      <ProviderManagerModal
        isOpen={providerManagerOpen}
        onClose={() => setProviderManagerOpen(false)}
        onAutoStartSuccess={() => {
          showToast('Oracle Cloud / Docker Container Auto-Startup Completed');
          refreshPlatformData();
        }}
      />

      {/* 8. Reconnect Modal */}
      <ReconnectModal
        isOpen={reconnectOpen}
        onClose={() => setReconnectOpen(false)}
        onOpenWizard={() => setWizardOpen(true)}
        onOpenProviderManager={() => setProviderManagerOpen(true)}
      />

      {/* 9. Pipeline Test Modal */}
      <PipelineTestModal
        isOpen={pipelineTestOpen}
        onClose={() => setPipelineTestOpen(false)}
      />

      {/* 10. Authentication Modal (Initial Setup & Login) */}
      <AuthModal
        isOpen={authModalOpen}
        requiresSetup={requiresSetup}
        onSuccess={(u) => {
          setCurrentUser(u);
          setAuthModalOpen(false);
          refreshPlatformData();
        }}
      />

      {/* 11. Role-Based Access Control User Management Modal */}
      <UserManagementModal
        isOpen={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
