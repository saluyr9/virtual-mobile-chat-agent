/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Zap,
  Play,
  Square,
  RefreshCw,
  Pause,
  AlertCircle,
  CheckCircle2,
  Clock,
  Smartphone,
  ChevronRight,
  Filter,
  Layers,
} from 'lucide-react';

interface WorkflowsWorkspaceProps {
  tasks: any[];
  phones: any[];
  onPauseTask: (id: string) => Promise<void>;
  onResumeTask: (id: string) => Promise<void>;
  onRetryTask: (id: string) => Promise<void>;
  onCancelTask: (id: string) => Promise<void>;
  onApproveTask: (id: string) => Promise<void>;
  onPauseScheduler: () => Promise<void>;
  onResumeScheduler: () => Promise<void>;
  onResumeAfterStopAll: () => Promise<void>;
  onOpenNewTask: () => void;
}

export const WorkflowsWorkspace: React.FC<WorkflowsWorkspaceProps> = ({
  tasks,
  phones,
  onPauseTask,
  onResumeTask,
  onRetryTask,
  onCancelTask,
  onApproveTask,
  onPauseScheduler,
  onResumeScheduler,
  onResumeAfterStopAll,
  onOpenNewTask,
}) => {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(tasks[0]?.id || null);
  const [statusFilter, setStatusFilter] = useState('');

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0];

  const filteredTasks = tasks.filter((t) => !statusFilter || t.status === statusFilter);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400">
            COMPLETED
          </span>
        );
      case 'running':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-400 animate-pulse">
            RUNNING
          </span>
        );
      case 'queued':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400">
            QUEUED
          </span>
        );
      case 'paused':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
            PAUSED
          </span>
        );
      case 'failed':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400">
            FAILED
          </span>
        );
      case 'cancelled':
      default:
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-500">
            CANCELLED
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <Zap className="w-5 h-5 text-blue-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">Automation Workflows &amp; Tasks</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-500/20 text-blue-300">
              Durable Queue
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Distributed background scheduler with bounded concurrency, automatic task leases, retry recovery, and crash safety.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onPauseScheduler}
            className="px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl transition"
          >
            Pause Queue
          </button>
          <button
            onClick={onResumeScheduler}
            className="px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl transition"
          >
            Resume Queue
          </button>
          <button
            onClick={onResumeAfterStopAll}
            className="px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-800 rounded-xl transition"
          >
            Clear Halt
          </button>
          <button
            onClick={onOpenNewTask}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 rounded-xl transition"
          >
            <Zap className="w-3.5 h-3.5" />
            New Workflow
          </button>
        </div>
      </div>

      {/* Main Container */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols): Tasks List */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl space-y-3">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="font-bold text-white text-sm">Execution Queue ({filteredTasks.length})</h3>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2 py-1 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-300 focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="running">Running</option>
              <option value="queued">Queued</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
              <option value="paused">Paused</option>
            </select>
          </div>

          <div className="space-y-2 max-h-[580px] overflow-y-auto">
            {filteredTasks.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No tasks match filter.</p>
            ) : (
              filteredTasks.map((t) => {
                const isSelected = selectedTask?.id === t.id;
                const s = t.summary || {};
                const total = s.total || 1;
                const done = (s.completed || 0) + (s.failed || 0) + (s.cancelled || 0);
                const percent = Math.round((done / total) * 100);

                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTaskId(t.id)}
                    className={`p-3.5 rounded-xl border cursor-pointer transition ${
                      isSelected
                        ? 'bg-indigo-950/40 border-indigo-500 shadow-md'
                        : 'bg-slate-950/70 border-slate-800/80 hover:bg-slate-850'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-xs text-white line-clamp-1">{t.instruction || t.id}</p>
                      {getStatusBadge(t.status)}
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>{total} device targets</span>
                      <span>{percent}% done</span>
                    </div>

                    <div className="w-full bg-slate-800 rounded-full h-1 mt-1.5 overflow-hidden">
                      <div className="bg-blue-500 h-1 rounded-full" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column (7 cols): Task Details, Progress & Target Results */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-5">
          {selectedTask ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div>
                  <h3 className="font-bold text-white text-base">{selectedTask.instruction || 'Workflow Execution'}</h3>
                  <p className="text-xs font-mono text-slate-500 mt-0.5">ID: {selectedTask.id}</p>
                </div>

                <div className="flex items-center gap-2">
                  {selectedTask.status === 'running' && (
                    <button
                      onClick={() => onPauseTask(selectedTask.id)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                  )}
                  {selectedTask.status === 'paused' && (
                    <button
                      onClick={() => onResumeTask(selectedTask.id)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Resume
                    </button>
                  )}
                  {(selectedTask.status === 'failed' || selectedTask.status === 'cancelled') && (
                    <button
                      onClick={() => onRetryTask(selectedTask.id)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry Failed
                    </button>
                  )}
                  {selectedTask.status === 'waiting' && (
                    <button
                      onClick={() => onApproveTask(selectedTask.id)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve &amp; Run
                    </button>
                  )}
                  {['running', 'queued', 'paused'].includes(selectedTask.status) && (
                    <button
                      onClick={() => onCancelTask(selectedTask.id)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-300 bg-rose-950/60 hover:bg-rose-900 border border-rose-800 rounded-lg transition"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Progress Summary Cards */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
                <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Total</span>
                  <span className="text-base font-black text-white">{selectedTask.summary?.total || 1}</span>
                </div>
                <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-blue-400 block text-[10px] uppercase font-bold">Running</span>
                  <span className="text-base font-black text-blue-400">{selectedTask.summary?.running || 0}</span>
                </div>
                <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-amber-400 block text-[10px] uppercase font-bold">Queued</span>
                  <span className="text-base font-black text-amber-400">{selectedTask.summary?.queued || 0}</span>
                </div>
                <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-emerald-400 block text-[10px] uppercase font-bold">Done</span>
                  <span className="text-base font-black text-emerald-400">{selectedTask.summary?.completed || 0}</span>
                </div>
                <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-rose-400 block text-[10px] uppercase font-bold">Failed</span>
                  <span className="text-base font-black text-rose-400">{selectedTask.summary?.failed || 0}</span>
                </div>
                <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Cancelled</span>
                  <span className="text-base font-black text-slate-400">{selectedTask.summary?.cancelled || 0}</span>
                </div>
              </div>

              {/* Targets List */}
              <div>
                <h4 className="text-xs font-bold text-white mb-2">Target Phones &amp; Step Results</h4>
                <div className="max-h-56 overflow-y-auto border border-slate-800 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-2.5 font-semibold">Phone ID</th>
                        <th className="p-2.5 font-semibold">Status</th>
                        <th className="p-2.5 font-semibold">Current Step</th>
                        <th className="p-2.5 font-semibold">Result / Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {(selectedTask.targets || []).length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-4 text-center text-slate-500">
                            No targets recorded.
                          </td>
                        </tr>
                      ) : (
                        (selectedTask.targets || []).map((t: any, idx: number) => (
                          <tr key={idx} className="hover:bg-slate-850">
                            <td className="p-2.5 font-mono text-slate-300">{t.phone_id?.slice(0, 8)}</td>
                            <td className="p-2.5">{getStatusBadge(t.status)}</td>
                            <td className="p-2.5 text-slate-400">{t.step || 'Completed'}</td>
                            <td className="p-2.5 text-slate-300 max-w-xs truncate">{t.error || t.result || 'OK'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500 py-12 text-center">Select a task on the left to view details.</p>
          )}
        </div>
      </div>
    </div>
  );
};
