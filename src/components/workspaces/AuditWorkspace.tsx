/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  FileText,
  Shield,
  Search,
  Filter,
  RefreshCw,
  Clock,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

interface AuditWorkspaceProps {
  logs: any[];
  auditLogs: any[];
  onRefresh: () => void;
}

export const AuditWorkspace: React.FC<AuditWorkspaceProps> = ({
  logs,
  auditLogs,
  onRefresh,
}) => {
  const [filterKind, setFilterKind] = useState('');
  const [search, setSearch] = useState('');

  const displayLogs = (logs.length > 0 ? logs : auditLogs).filter((l) => {
    const matchesKind = !filterKind || l.kind === filterKind;
    const matchesSearch =
      !search ||
      (l.line && l.line.toLowerCase().includes(search.toLowerCase())) ||
      (l.action && l.action.toLowerCase().includes(search.toLowerCase())) ||
      (l.phone_id && l.phone_id.toLowerCase().includes(search.toLowerCase()));
    return matchesKind && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">Security &amp; System Audit Trail</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-500/20 text-indigo-300">
              Immutable Logs
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Tamper-evident audit log of all device lifecycle events, task executions, human approvals, and security-relevant actions.
          </p>
        </div>

        <button
          onClick={onRefresh}
          className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white rounded-xl transition shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-900 border border-slate-800 rounded-2xl">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative min-w-[200px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter audit events or phone ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 focus:outline-none"
            />
          </div>

          <select
            value={filterKind}
            onChange={(e) => setFilterKind(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-300 focus:outline-none"
          >
            <option value="">All Kinds</option>
            <option value="task">Tasks</option>
            <option value="provider">Provider</option>
            <option value="auth">Auth &amp; Security</option>
            <option value="recovery">Recovery</option>
          </select>
        </div>

        <span className="text-xs text-slate-500">{displayLogs.length} events logged</span>
      </div>

      {/* Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        {displayLogs.length === 0 ? (
          <p className="p-12 text-center text-xs text-slate-500">No audit events match your filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3.5 font-semibold">Timestamp</th>
                  <th className="p-3.5 font-semibold">Kind / Action</th>
                  <th className="p-3.5 font-semibold">Target Phone</th>
                  <th className="p-3.5 font-semibold">Event Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                {displayLogs.map((log, idx) => (
                  <tr key={idx} className="hover:bg-slate-800/30 transition">
                    <td className="p-3.5 text-slate-400">
                      {log.at ? new Date(log.at).toLocaleString() : '—'}
                    </td>
                    <td className="p-3.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300 font-sans uppercase">
                        {log.kind || log.action || 'EVENT'}
                      </span>
                    </td>
                    <td className="p-3.5 text-indigo-400 font-sans">
                      {log.phone_id ? log.phone_id.slice(0, 8) : 'Fleet-Wide'}
                    </td>
                    <td className="p-3.5 text-slate-200 font-sans max-w-md truncate">
                      {log.line || log.details || JSON.stringify(log)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
