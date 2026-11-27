/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Smartphone,
  Search,
  Filter,
  Plus,
  Play,
  Square,
  RefreshCw,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  Activity,
  Zap,
  Server,
  X,
  HardDrive,
  Cpu,
} from 'lucide-react';

interface PhonesWorkspaceProps {
  phones: any[];
  selectedPhoneIds: string[];
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onSelectMatching: (filter: string) => void;
  onPhoneAction: (id: string, action: 'start' | 'stop' | 'restart' | 'reset') => Promise<void>;
  onDeletePhone: (id: string, name: string) => Promise<void>;
  onBulkAction: (op: 'start' | 'stop' | 'restart' | 'delete') => Promise<void>;
  onCheckHealth: (id: string) => Promise<void>;
  onOpenPhoneWorkspace: (phone: any) => void;
  onCreatePhone: (config: any) => Promise<void>;
  onOpenNewTaskForSelected: () => void;
}

export const PhonesWorkspace: React.FC<PhonesWorkspaceProps> = ({
  phones,
  selectedPhoneIds,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onSelectMatching,
  onPhoneAction,
  onDeletePhone,
  onBulkAction,
  onCheckHealth,
  onOpenPhoneWorkspace,
  onCreatePhone,
  onOpenNewTaskForSelected,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [wizardOpen, setWizardOpen] = useState(false);

  // New Phone Wizard state
  const [newName, setNewName] = useState('Virtual Phone');
  const [newAndroidVer, setNewAndroidVer] = useState('13');
  const [newImage, setNewImage] = useState('redroid/redroid:13.0.0-arm64');
  const [newCpu, setNewCpu] = useState('4');
  const [newRam, setNewRam] = useState('8GB');
  const [newStorage, setNewStorage] = useState('32GB');
  const [newResolution, setNewResolution] = useState('1080x2400');
  const [newDpi, setNewDpi] = useState('420');
  const [newProvider, setNewProvider] = useState('oracle_cloud');
  const [newNetwork, setNewNetwork] = useState('default');
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);

  // Filter phones
  const filtered = phones.filter((p) => {
    const matchesSearch =
      !searchQuery ||
      (p.name && p.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (p.id && p.id.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesStatus = !statusFilter || p.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginatedPhones = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreationError(null);
    try {
      await onCreatePhone({
        name: newName.trim() || 'Virtual Phone',
        androidVersion: newAndroidVer,
        image: newImage,
        cpu: Number(newCpu),
        ram: newRam,
        storage: newStorage,
        resolution: newResolution,
        dpi: Number(newDpi),
        provider: newProvider,
        network: newNetwork,
      });
      setWizardOpen(false);
    } catch (err: any) {
      setCreationError(err.message || 'Creation failed');
    } finally {
      setCreating(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'online':
      case 'running':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Online
          </span>
        );
      case 'starting':
      case 'provisioning':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-400 border border-blue-500/30">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-ping" />
            Starting...
          </span>
        );
      case 'stopping':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">
            Stopping
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-400 border border-rose-500/30">
            <AlertCircle className="w-3 h-3 text-rose-400" />
            Failed
          </span>
        );
      case 'stopped':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-400 border border-slate-700">
            Stopped
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Filter & Bulk Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative min-w-[220px] max-w-xs flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search phone name or ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-300 focus:outline-none focus:border-indigo-500"
            >
              <option value="">All Statuses</option>
              <option value="online">Online / Running</option>
              <option value="stopped">Stopped</option>
              <option value="provisioning">Provisioning</option>
              <option value="failed">Failed</option>
            </select>

            <select
              onChange={(e) => {
                if (e.target.value) onSelectMatching(e.target.value);
              }}
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-300 focus:outline-none focus:border-indigo-500"
            >
              <option value="">Select Quick Group...</option>
              <option value="all">Select All ({phones.length})</option>
              <option value="online">Select All Online</option>
              <option value="stopped">Select All Stopped</option>
              <option value="failed">Select All Failed</option>
            </select>
          </div>

          <button
            onClick={() => setWizardOpen(true)}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 rounded-xl transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            Create Virtual Phone
          </button>
        </div>

        {/* Selected phones bulk action bar */}
        {selectedPhoneIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-indigo-950/40 border border-indigo-800/60 rounded-xl">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
              <Smartphone className="w-4 h-4" />
              <span>{selectedPhoneIds.length} phone(s) selected</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={onOpenNewTaskForSelected}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition"
              >
                <Zap className="w-3.5 h-3.5" />
                Run AI Task
              </button>
              <button
                onClick={() => onBulkAction('start')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition"
              >
                <Play className="w-3.5 h-3.5" />
                Start
              </button>
              <button
                onClick={() => onBulkAction('stop')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition"
              >
                <Square className="w-3.5 h-3.5" />
                Stop
              </button>
              <button
                onClick={() => onBulkAction('restart')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Restart
              </button>
              <button
                onClick={() => onBulkAction('delete')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-300 bg-rose-950/80 hover:bg-rose-900 rounded-lg transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
              <button
                onClick={onClearSelection}
                className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-white transition"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Phones Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        {paginatedPhones.length === 0 ? (
          <div className="py-16 text-center text-slate-400">
            <Smartphone className="w-10 h-10 text-slate-600 mx-auto mb-3" />
            <h3 className="text-base font-bold text-white">No virtual phones found</h3>
            <p className="text-xs text-slate-500 mt-1">
              {searchQuery || statusFilter
                ? 'Try adjusting your search criteria.'
                : 'Create your first virtual Android phone to begin.'}
            </p>
            <button
              onClick={() => setWizardOpen(true)}
              className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Create Phone
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-4 w-10">
                    <input
                      type="checkbox"
                      checked={
                        paginatedPhones.length > 0 &&
                        paginatedPhones.every((p) => selectedPhoneIds.includes(p.id))
                      }
                      onChange={(e) => {
                        if (e.target.value) onSelectAll();
                        else onClearSelection();
                      }}
                      className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
                    />
                  </th>
                  <th className="p-4 font-semibold">Phone Name &amp; ID</th>
                  <th className="p-4 font-semibold">Status</th>
                  <th className="p-4 font-semibold">Provider / Host</th>
                  <th className="p-4 font-semibold">Android OS</th>
                  <th className="p-4 font-semibold">Last Contact</th>
                  <th className="p-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paginatedPhones.map((phone) => {
                  const isSelected = selectedPhoneIds.includes(phone.id);
                  const isOnline = phone.status === 'online' || phone.status === 'running';

                  return (
                    <tr
                      key={phone.id}
                      className={`hover:bg-slate-800/30 transition ${isSelected ? 'bg-indigo-950/20' : ''}`}
                    >
                      <td className="p-4">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onToggleSelect(phone.id)}
                          className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
                        />
                      </td>

                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          <div
                            onClick={() => onOpenPhoneWorkspace(phone)}
                            className="w-8 h-8 rounded-lg bg-indigo-600/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 cursor-pointer hover:scale-105 transition"
                            title="Open interactive phone workspace"
                          >
                            <Smartphone className="w-4 h-4" />
                          </div>
                          <div>
                            <button
                              onClick={() => onOpenPhoneWorkspace(phone)}
                              className="font-bold text-white hover:text-indigo-400 text-left transition flex items-center gap-1.5"
                            >
                              {phone.name}
                              <ExternalLink className="w-3 h-3 opacity-60" />
                            </button>
                            <p className="text-[11px] text-slate-500 font-mono mt-0.5">{phone.id}</p>
                          </div>
                        </div>
                      </td>

                      <td className="p-4">{getStatusBadge(phone.status)}</td>

                      <td className="p-4">
                        <span className="font-medium text-slate-300">
                          {phone.providerLabel || phone.provider || 'Oracle Cloud ARM'}
                        </span>
                        <div className="text-[10px] text-slate-500">Redroid Virtual Host</div>
                      </td>

                      <td className="p-4">
                        <span className="font-medium text-slate-300">
                          Android {phone.androidVersion || '13'}
                        </span>
                        <div className="text-[10px] text-slate-500">1080×2400 (420 DPI)</div>
                      </td>

                      <td className="p-4 text-slate-400">
                        {phone.updated ? new Date(phone.updated).toLocaleTimeString() : 'Recently'}
                      </td>

                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => onOpenPhoneWorkspace(phone)}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition"
                            title="Open live phone frame"
                          >
                            Console
                          </button>

                          {isOnline ? (
                            <button
                              onClick={() => onPhoneAction(phone.id, 'stop')}
                              className="px-2 py-1 text-xs text-amber-300 bg-amber-950/60 hover:bg-amber-900 border border-amber-800 rounded-lg transition"
                              title="Stop container"
                            >
                              Stop
                            </button>
                          ) : (
                            <button
                              onClick={() => onPhoneAction(phone.id, 'start')}
                              className="px-2 py-1 text-xs text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-800 rounded-lg transition"
                              title="Start container"
                            >
                              Start
                            </button>
                          )}

                          <button
                            onClick={() => onPhoneAction(phone.id, 'restart')}
                            className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
                            title="Graceful restart"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => onCheckHealth(phone.id)}
                            className="p-1 text-slate-400 hover:text-indigo-400 hover:bg-slate-800 rounded-lg transition"
                            title="Verify ADB & provider reachability"
                          >
                            <Activity className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => onDeletePhone(phone.id, phone.name)}
                            className="p-1 text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition"
                            title="Delete virtual phone"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        {filtered.length > 0 && (
          <div className="flex items-center justify-between p-4 bg-slate-950/60 border-t border-slate-800 text-xs">
            <div className="text-slate-400">
              Showing {(currentPage - 1) * pageSize + 1} to{' '}
              {Math.min(filtered.length, currentPage * pageSize)} of {filtered.length} devices
            </div>

            <div className="flex items-center gap-2">
              <button
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-slate-300 rounded-lg border border-slate-800 transition"
              >
                Previous
              </button>
              <span className="font-semibold text-white px-2">
                Page {currentPage} of {totalPages}
              </span>
              <button
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-slate-300 rounded-lg border border-slate-800 transition"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Creation Wizard Modal */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Create Virtual Android Phone</h3>
                  <p className="text-xs text-slate-400">Hardware Redroid container provisioning</p>
                </div>
              </div>
              <button
                onClick={() => setWizardOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {creationError && (
              <div className="mt-4 p-3 bg-rose-950/60 border border-rose-800 rounded-xl text-rose-200 text-xs">
                {creationError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Phone Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Pixel 8 Pro (Testing)"
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Android Version</label>
                  <select
                    value={newAndroidVer}
                    onChange={(e) => {
                      setNewAndroidVer(e.target.value);
                      if (e.target.value === '14') setNewImage('redroid/redroid:14.0.0-latest');
                      else if (e.target.value === '13') setNewImage('redroid/redroid:13.0.0-arm64');
                      else if (e.target.value === '12') setNewImage('redroid/redroid:12.0.0-latest');
                      else setNewImage('redroid/redroid:11.0.0-latest');
                    }}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="14">Android 14 (UpsideDownCake)</option>
                    <option value="13">Android 13 (Tiramisu - Recommended)</option>
                    <option value="12">Android 12 (Snow Cone)</option>
                    <option value="11">Android 11 (Red Velvet)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Assigned Provider</label>
                  <select
                    value={newProvider}
                    onChange={(e) => setNewProvider(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="oracle_cloud">Oracle Cloud ARM (Always-Free A1)</option>
                    <option value="docker_remote">Remote Docker Host (TLS)</option>
                    <option value="mock">Local Simulator (Development)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Container Image</label>
                <input
                  type="text"
                  value={newImage}
                  onChange={(e) => setNewImage(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-300 font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">CPU Allocation</label>
                  <select
                    value={newCpu}
                    onChange={(e) => setNewCpu(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="2">2 OCPUs (Balanced)</option>
                    <option value="4">4 OCPUs (Recommended)</option>
                    <option value="8">8 OCPUs (High Performance)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">RAM</label>
                  <select
                    value={newRam}
                    onChange={(e) => setNewRam(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="4GB">4 GB</option>
                    <option value="8GB">8 GB (Optimal)</option>
                    <option value="12GB">12 GB</option>
                    <option value="24GB">24 GB (Max A1)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Storage</label>
                  <select
                    value={newStorage}
                    onChange={(e) => setNewStorage(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="16GB">16 GB</option>
                    <option value="32GB">32 GB (Persistent)</option>
                    <option value="64GB">64 GB</option>
                    <option value="100GB">100 GB</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Display Resolution</label>
                  <select
                    value={newResolution}
                    onChange={(e) => setNewResolution(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="1080x2400">1080 × 2400 (FHD+ Standard)</option>
                    <option value="720x1600">720 × 1600 (Low Bandwidth)</option>
                    <option value="1440x3200">1440 × 3200 (QHD+ High Res)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Density (DPI)</label>
                  <select
                    value={newDpi}
                    onChange={(e) => setNewDpi(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="320">320 DPI (Compact)</option>
                    <option value="420">420 DPI (Standard)</option>
                    <option value="480">480 DPI (High Detail)</option>
                  </select>
                </div>
              </div>

              <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl text-slate-400 text-[11px] space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-300">
                  <HardDrive className="w-3.5 h-3.5 text-indigo-400" />
                  Persistent Volume: /var/data/virtual_master_android
                </div>
                <p>Applications, settings, and files survive normal restarts and container re-creations.</p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setWizardOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-xl shadow-md transition flex items-center gap-2"
                >
                  {creating && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {creating ? 'Provisioning Android Container...' : 'Provision Virtual Phone'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
