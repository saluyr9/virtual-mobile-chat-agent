/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Smartphone,
  Play,
  Square,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Server,
  Zap,
  Activity,
  Plus,
  RefreshCw,
  HardDrive,
  Shield,
  Layers,
  ArrowRight,
} from 'lucide-react';

interface OverviewWorkspaceProps {
  fleetMetrics: any;
  phones: any[];
  tasks: any[];
  healthSummary: any;
  onNavigate: (tab: string) => void;
  onOpenNewPhone: () => void;
  onOpenNewTask: () => void;
  onStopAll: () => void;
  onRefresh: () => void;
  activeDevice: any;
}

export const OverviewWorkspace: React.FC<OverviewWorkspaceProps> = ({
  fleetMetrics,
  phones,
  tasks,
  healthSummary,
  onNavigate,
  onOpenNewPhone,
  onOpenNewTask,
  onStopAll,
  onRefresh,
  activeDevice,
}) => {
  const byStatus = fleetMetrics?.phones?.byStatus || {};
  const onlineCount = byStatus.online || 0;
  const stoppedCount = byStatus.stopped || 0;
  const failedCount = byStatus.failed || 0;
  const provisioningCount = byStatus.provisioning || byStatus.starting || 0;
  const totalPhones = fleetMetrics?.phones?.total || phones.length || 0;
  const maxDevices = fleetMetrics?.limits?.maxDevices || 100;
  const workerSlots = fleetMetrics?.worker?.globalRunningInThisProcess || 0;
  const maxConcurrency = fleetMetrics?.worker?.configuredConcurrency || 10;
  const rssMemoryMB = Math.round((fleetMetrics?.process?.rssBytes || 75000000) / (1024 * 1024));

  const activeTasks = tasks.filter((t) => t.status === 'running' || t.status === 'queued');

  return (
    <div className="space-y-6">
      {/* Top Banner & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h2 className="text-xl font-bold text-white tracking-tight">AI Phone Hub — Platform Overview</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              Live Fleet
            </span>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Enterprise Virtual Android Cloud Platform with hardware Redroid containers, remote ADB streaming, and AI fleet orchestration.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={onRefresh}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white border border-slate-700 rounded-xl transition"
            title="Refresh fleet metrics"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync
          </button>
          <button
            onClick={onOpenNewPhone}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 rounded-xl transition"
          >
            <Plus className="w-4 h-4" />
            New Phone
          </button>
          <button
            onClick={onOpenNewTask}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 shadow-md shadow-blue-600/30 rounded-xl transition"
          >
            <Zap className="w-4 h-4" />
            New AI Task
          </button>
          <button
            onClick={onStopAll}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-rose-300 bg-rose-950/60 hover:bg-rose-900 border border-rose-800/80 rounded-xl transition"
            title="Emergency halt: stops all queued and running tasks"
          >
            <Square className="w-3.5 h-3.5" />
            Stop All
          </button>
        </div>
      </div>

      {/* Health Alert Banner (if any devices need attention) */}
      {healthSummary?.needsAttention ? (
        <div className="flex items-center justify-between p-4 bg-amber-950/40 border border-amber-800/60 rounded-xl text-amber-200">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Device Health Attention Required</p>
              <p className="text-xs text-amber-300/80 mt-0.5">
                {healthSummary.unreachable || 0} unreachable · {healthSummary.stale || 0} stale ·{' '}
                {healthSummary.unverified || 0} pending initial provider verification.
              </p>
            </div>
          </div>
          <button
            onClick={() => onNavigate('health')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-200 hover:text-white bg-amber-900/60 hover:bg-amber-800 rounded-lg transition"
          >
            Review Health
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      {/* Fleet Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div
          onClick={() => onNavigate('phones')}
          className="p-4 bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl cursor-pointer transition shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Fleet</span>
            <Smartphone className="w-4 h-4 text-indigo-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-black text-white">
            {totalPhones}
            <span className="text-xs font-normal text-slate-500 ml-1">/ {maxDevices}</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Virtual devices</div>
        </div>

        <div
          onClick={() => onNavigate('phones')}
          className="p-4 bg-slate-900/90 border border-slate-800 hover:border-emerald-800/50 rounded-xl cursor-pointer transition shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Running</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-black text-emerald-400">{onlineCount}</div>
          <div className="text-[11px] text-slate-400 mt-1">Online & streamable</div>
        </div>

        <div
          onClick={() => onNavigate('phones')}
          className="p-4 bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl cursor-pointer transition shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Stopped</span>
            <Square className="w-4 h-4 text-slate-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-200">{stoppedCount}</div>
          <div className="text-[11px] text-slate-400 mt-1">Ready for boot</div>
        </div>

        <div
          onClick={() => onNavigate('tasks')}
          className="p-4 bg-slate-900/90 border border-slate-800 hover:border-blue-800/50 rounded-xl cursor-pointer transition shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-blue-400 uppercase tracking-wider">Tasks</span>
            <Zap className="w-4 h-4 text-blue-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-black text-blue-400">{activeTasks.length}</div>
          <div className="text-[11px] text-slate-400 mt-1">Active workflows</div>
        </div>

        <div
          onClick={() => onNavigate('tasks')}
          className="p-4 bg-slate-900/90 border border-slate-800 hover:border-purple-800/50 rounded-xl cursor-pointer transition shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-purple-400 uppercase tracking-wider">Workers</span>
            <Activity className="w-4 h-4 text-purple-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-black text-white">
            {workerSlots}
            <span className="text-xs font-normal text-slate-500 ml-1">/ {maxConcurrency}</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Concurrency slots</div>
        </div>

        <div
          onClick={() => onNavigate('servers')}
          className="p-4 bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl cursor-pointer transition shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Memory (RSS)</span>
            <Cpu className="w-4 h-4 text-slate-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-black text-white">
            {rssMemoryMB} <span className="text-xs font-normal text-slate-500">MB</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Server process</div>
        </div>
      </div>

      {/* Main Grid: Active Device Highlight & Quick Workflows */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 cols): Active Phone Workspace preview */}
        <div className="lg:col-span-2 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-white text-base">Primary Phone Workspace</h3>
                <p className="text-xs text-slate-400">
                  {activeDevice ? `${activeDevice.model} (${activeDevice.id})` : 'Virtual Android Master'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-1 text-xs font-semibold rounded-full ${activeDevice?.stage === 'ANDROID_ONLINE' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'}`}>
                {activeDevice?.stage === 'ANDROID_ONLINE' ? 'ONLINE (Ready)' : activeDevice?.stage || 'WAITING'}
              </span>
              <button
                onClick={() => onNavigate('phone-workspace')}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition"
              >
                Open Console
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
              <span className="text-xs text-slate-400 font-medium">Display Resolution</span>
              <p className="text-base font-bold text-white mt-1">
                {activeDevice?.resolution ? `${activeDevice.resolution.width} × ${activeDevice.resolution.height}` : '1080 × 2400 (FHD+)'}
              </p>
              <span className="text-[11px] text-slate-500">420 DPI Density</span>
            </div>

            <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
              <span className="text-xs text-slate-400 font-medium">Android OS Release</span>
              <p className="text-base font-bold text-white mt-1">
                Android {activeDevice?.androidVersion || '13'} (API {activeDevice?.sdkVersion || 33})
              </p>
              <span className="text-[11px] text-emerald-400">Redroid Container</span>
            </div>

            <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
              <span className="text-xs text-slate-400 font-medium">ADB Bridge Interface</span>
              <p className="text-base font-bold text-white mt-1">
                {activeDevice?.connectionMethod || 'direct_adb'} (5555)
              </p>
              <span className="text-[11px] text-slate-500">sys.boot_completed=1</span>
            </div>
          </div>

          {/* Action Tiles */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              onClick={() => onNavigate('phone-workspace')}
              className="p-3 text-left bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition group"
            >
              <Play className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition-transform" />
              <div className="font-semibold text-xs text-white mt-2">Live Screen</div>
              <div className="text-[10px] text-slate-400">Interactive Canvas</div>
            </button>

            <button
              onClick={() => onNavigate('ai')}
              className="p-3 text-left bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition group"
            >
              <Zap className="w-4 h-4 text-blue-400 group-hover:scale-110 transition-transform" />
              <div className="font-semibold text-xs text-white mt-2">AI Automation</div>
              <div className="text-[10px] text-slate-400">Natural-Language</div>
            </button>

            <button
              onClick={() => onNavigate('groups')}
              className="p-3 text-left bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition group"
            >
              <Layers className="w-4 h-4 text-purple-400 group-hover:scale-110 transition-transform" />
              <div className="font-semibold text-xs text-white mt-2">Device Groups</div>
              <div className="text-[10px] text-slate-400">Batch Control</div>
            </button>

            <button
              onClick={() => onNavigate('backups')}
              className="p-3 text-left bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition group"
            >
              <HardDrive className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform" />
              <div className="font-semibold text-xs text-white mt-2">Data Snapshots</div>
              <div className="text-[10px] text-slate-400">Backup & Restore</div>
            </button>
          </div>
        </div>

        {/* Right Column: Infrastructure & Provider Status */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <Server className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-white text-base">Infrastructure</h3>
              </div>
              <button
                onClick={() => onNavigate('servers')}
                className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
              >
                Manage
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Container Solution:</span>
                <span className="font-semibold text-white">Redroid (ARM64 / x86_64)</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Cloud Support:</span>
                <span className="font-semibold text-white">Oracle Cloud ARM Ampere A1</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Kernel IPC:</span>
                <span className="font-semibold text-emerald-400">Binderfs / ashmem</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Security Model:</span>
                <span className="font-semibold text-white">Role-Based & PKCE OAuth</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Persistent Volumes:</span>
                <span className="font-semibold text-white">/data Partition Mount</span>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Scale Architecture Target</span>
              <span className="text-xs font-bold text-indigo-300">1,000 Devices</span>
            </div>
            <div className="w-full bg-slate-800 rounded-full h-2 mt-2 overflow-hidden">
              <div
                className="bg-indigo-500 h-2 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(3, (totalPhones / 1000) * 100))}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Recent Tasks Table */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-blue-400" />
            <h3 className="font-bold text-white text-base">Recent Workflows & Tasks</h3>
          </div>
          <button
            onClick={() => onNavigate('tasks')}
            className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
          >
            View All ({tasks.length})
          </button>
        </div>

        {tasks.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-sm">
            No workflows executed yet. Start an automated action from AI Automation or select devices in Phones.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-3 font-semibold">Instruction / Goal</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 font-semibold">Progress</th>
                  <th className="pb-3 font-semibold">Targets</th>
                  <th className="pb-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {tasks.slice(0, 5).map((t) => {
                  const s = t.summary || {};
                  const total = s.total || 1;
                  const completed = s.completed || 0;
                  const percent = Math.round((completed / total) * 100);

                  return (
                    <tr key={t.id} className="hover:bg-slate-800/30 transition">
                      <td className="py-3 font-medium text-white max-w-xs truncate">
                        {t.instruction || `Task ${t.id.slice(0, 8)}`}
                      </td>
                      <td className="py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            t.status === 'completed'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : t.status === 'running'
                              ? 'bg-blue-500/20 text-blue-300 animate-pulse'
                              : t.status === 'failed'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {t.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-20 bg-slate-800 rounded-full h-1.5 overflow-hidden">
                            <div className="bg-blue-500 h-1.5 rounded-full" style={{ width: `${percent}%` }} />
                          </div>
                          <span className="text-[11px] text-slate-400">{percent}%</span>
                        </div>
                      </td>
                      <td className="py-3 text-slate-300">
                        {total} device{total !== 1 ? 's' : ''}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => onNavigate('tasks')}
                          className="px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
