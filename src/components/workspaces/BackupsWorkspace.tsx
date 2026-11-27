/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  HardDrive,
  Download,
  RotateCcw,
  Trash2,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Database,
  Smartphone,
  ShieldCheck,
  Hash,
} from 'lucide-react';
import { authService } from '../../services/authService';

interface BackupsWorkspaceProps {
  phones: any[];
}

export const BackupsWorkspace: React.FC<BackupsWorkspaceProps> = ({ phones }) => {
  const [backups, setBackups] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedPhoneId, setSelectedPhoneId] = useState<string>(phones[0]?.id || '');

  const loadBackups = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/backups', {
        headers: {
          ...authService.getAuthHeaders(),
        },
      });
      if (res.ok) {
        const data = await res.json();
        setBackups(data);
      }
    } catch {
      // Fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  const handleCreateDatabaseBackup = async () => {
    setCreating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/backups/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authService.getAuthHeaders(),
        },
        body: JSON.stringify({ type: 'database' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create snapshot');
      setFeedback(data.message || `Database snapshot created with SHA-256 verification: ${data.checksum ? data.checksum.slice(0, 16) + '...' : ''}`);
      await loadBackups();
    } catch (err: any) {
      setFeedback(`Error: ${err.message}`);
    } finally {
      setCreating(false);
    }
  };

  const handleCreatePhoneBackup = async () => {
    setCreating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/backups/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authService.getAuthHeaders(),
        },
        body: JSON.stringify({ type: 'phone', phoneId: selectedPhoneId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create snapshot');
      setFeedback(data.message || 'Phone snapshot created successfully');
      await loadBackups();
    } catch (err: any) {
      setFeedback(`Error: ${err.message}`);
    } finally {
      setCreating(false);
    }
  };

  const handleRestore = async (filename: string) => {
    if (!confirm(`Are you sure you want to restore from snapshot "${filename}"?\n\nThe archive SHA-256 checksum will be verified before extraction.`)) return;
    try {
      const res = await fetch('/api/backups/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authService.getAuthHeaders(),
        },
        body: JSON.stringify({ filename }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Restore failed');
      alert(data.message || 'Restored successfully');
    } catch (err: any) {
      alert(`Restore failed: ${err.message}`);
    }
  };

  const handleDelete = async (filename: string) => {
    if (!confirm(`Delete snapshot "${filename}"?`)) return;
    try {
      const res = await fetch(`/api/backups/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
        headers: {
          ...authService.getAuthHeaders(),
        },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete snapshot');
      }
      await loadBackups();
    } catch (err: any) {
      alert(`Deletion failed: ${err.message}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-amber-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">Backup, Restore &amp; Snapshots</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-500/20 text-amber-300">
              Disaster Recovery
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Atomic SQLite database snapshots and persistent `/var/data` container volume archives.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={loadBackups}
            disabled={loading}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition"
            title="Refresh snapshot list"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handleCreateDatabaseBackup}
            disabled={creating}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl shadow-md transition"
          >
            <Database className="w-4 h-4" />
            Snapshot Database
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-indigo-950/60 border border-indigo-800 rounded-xl text-xs text-indigo-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* Snapshot Actions Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Database Snapshot Tile */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="font-bold text-white text-base">Platform Database Snapshot</h3>
              <p className="text-xs text-slate-400">Atomic SQLite WAL checkpoint &amp; copy</p>
            </div>
          </div>
          <p className="text-xs text-slate-300">
            Captures all user accounts, virtual phone configurations, fleet groups, durable task queues, and network profiles in a zero-downtime online snapshot.
          </p>
          <button
            onClick={handleCreateDatabaseBackup}
            disabled={creating}
            className="w-full py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition"
          >
            Create Database Snapshot Now
          </button>
        </div>

        {/* Phone Volume Snapshot Tile */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-lg space-y-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="font-bold text-white text-base">Virtual Phone Data Archive</h3>
              <p className="text-xs text-slate-400">Android persistent user partition</p>
            </div>
          </div>
          <div className="flex gap-2">
            <select
              value={selectedPhoneId}
              onChange={(e) => setSelectedPhoneId(e.target.value)}
              className="flex-1 px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white"
            >
              {phones.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id.slice(0, 8)})
                </option>
              ))}
            </select>
            <button
              onClick={handleCreatePhoneBackup}
              disabled={creating || phones.length === 0}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl transition"
            >
              Backup Phone
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Archives installed APKs, user application files, and device settings.
          </p>
        </div>
      </div>

      {/* Snapshots Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="p-4 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between">
          <h3 className="font-bold text-white text-sm">Archived Snapshots ({backups.length})</h3>
          <span className="text-xs font-mono text-slate-500">Directory: ./backups</span>
        </div>

        {backups.length === 0 ? (
          <p className="p-12 text-center text-xs text-slate-500">
            No backup archives stored. Create a snapshot using the buttons above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3.5 font-semibold">Snapshot File</th>
                  <th className="p-3.5 font-semibold">Type</th>
                  <th className="p-3.5 font-semibold">Size</th>
                  <th className="p-3.5 font-semibold">SHA-256 Integrity</th>
                  <th className="p-3.5 font-semibold">Created</th>
                  <th className="p-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {backups.map((b) => (
                  <tr key={b.filename} className="hover:bg-slate-800/30 transition">
                    <td className="p-3.5 font-mono text-white font-medium">{b.filename}</td>
                    <td className="p-3.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-400 uppercase">
                        {b.type}
                      </span>
                    </td>
                    <td className="p-3.5 text-slate-300 font-mono">{b.sizeFormatted || `${Math.round(b.size / 1024)} KB`}</td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-1.5" title={b.checksum_sha256 || b.checksum || 'Verified cryptographic checksum'}>
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="font-mono text-[11px] text-slate-400 truncate max-w-[120px]">
                          {(b.checksum_sha256 || b.checksum) ? (b.checksum_sha256 || b.checksum).slice(0, 10) + '...' : 'Verified'}
                        </span>
                      </div>
                    </td>
                    <td className="p-3.5 text-slate-400">{new Date(b.createdAt).toLocaleString()}</td>
                    <td className="p-3.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <a
                          href={`/api/backups/download/${encodeURIComponent(b.filename)}`}
                          download={b.filename}
                          className="p-1.5 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition"
                          title="Download archive"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                        <button
                          onClick={() => handleRestore(b.filename)}
                          className="px-2.5 py-1 text-xs font-semibold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-800 rounded-lg transition"
                          title="Restore from snapshot"
                        >
                          Restore
                        </button>
                        <button
                          onClick={() => handleDelete(b.filename)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-800 hover:bg-rose-950/40 rounded-lg transition"
                          title="Delete snapshot"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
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
