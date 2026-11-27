/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Layers,
  Plus,
  Play,
  Square,
  RefreshCw,
  Trash2,
  Users,
  Smartphone,
  CheckCircle2,
  X,
  Edit2,
  Zap,
} from 'lucide-react';

interface GroupsWorkspaceProps {
  groups: any[];
  phones: any[];
  onCreateGroup: (name: string, phoneIds: string[]) => Promise<void>;
  onRunGroup: (groupId: string, op: 'start' | 'stop' | 'restart') => Promise<void>;
  onDeleteGroup: (groupId: string, name: string) => Promise<void>;
  onUpdateGroup: (groupId: string, name: string, phoneIds: string[]) => Promise<void>;
  onOpenPhoneWorkspace: (phone: any) => void;
}

export const GroupsWorkspace: React.FC<GroupsWorkspaceProps> = ({
  groups,
  phones,
  onCreateGroup,
  onRunGroup,
  onDeleteGroup,
  onUpdateGroup,
  onOpenPhoneWorkspace,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<any | null>(null);
  const [groupName, setGroupName] = useState('');
  const [selectedPhones, setSelectedPhones] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [runningOp, setRunningOp] = useState<string | null>(null);

  const openCreateModal = () => {
    setEditingGroup(null);
    setGroupName('');
    setSelectedPhones([]);
    setModalOpen(true);
  };

  const openEditModal = (group: any) => {
    setEditingGroup(group);
    setGroupName(group.name);
    setSelectedPhones(group.phones ? group.phones.map((p: any) => p.id || p) : []);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setSaving(true);
    try {
      if (editingGroup) {
        await onUpdateGroup(editingGroup.id, groupName.trim(), selectedPhones);
      } else {
        await onCreateGroup(groupName.trim(), selectedPhones);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async (groupId: string, op: 'start' | 'stop' | 'restart') => {
    setRunningOp(`${groupId}-${op}`);
    try {
      await onRunGroup(groupId, op);
    } finally {
      setRunningOp(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-slate-900 border border-slate-800 rounded-2xl shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">Fleet Device Groups</h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-500/20 text-indigo-300">
              {groups.length} Groups
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Organize hundreds of virtual Android phones into logical fleets for bulk provisioning, simultaneous execution, and health monitoring.
          </p>
        </div>

        <button
          onClick={openCreateModal}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 rounded-xl transition shrink-0"
        >
          <Plus className="w-4 h-4" />
          Create Fleet Group
        </button>
      </div>

      {/* Groups Grid */}
      {groups.length === 0 ? (
        <div className="p-12 text-center bg-slate-900/80 border border-slate-800 rounded-2xl text-slate-400">
          <Layers className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-white">No device groups created</h3>
          <p className="text-xs text-slate-500 mt-1">
            Create your first group to manage and run bulk operations across multiple virtual phones at once.
          </p>
          <button
            onClick={openCreateModal}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Create Group
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groups.map((group) => {
            const memberPhones = group.phones || [];
            const isRunning = (op: string) => runningOp === `${group.id}-${op}`;

            return (
              <div
                key={group.id}
                className="p-5 bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-2xl shadow-lg transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-white text-base">{group.name}</h3>
                        <p className="text-[11px] text-slate-500 font-mono">ID: {group.id.slice(0, 10)}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openEditModal(group)}
                        className="p-1.5 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition"
                        title="Edit group membership"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteGroup(group.id, group.name)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-800 hover:bg-rose-950/40 rounded-lg transition"
                        title="Delete group (keeps phones)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                      <span className="font-semibold text-slate-300">
                        {group.phoneCount || memberPhones.length} Assigned Phone(s)
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1">
                      {memberPhones.length === 0 ? (
                        <span className="text-xs text-slate-500 italic">No phones assigned yet.</span>
                      ) : (
                        memberPhones.map((p: any, idx: number) => {
                          const name = typeof p === 'string' ? p.slice(0, 8) : p.name || p.id?.slice(0, 8);
                          return (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-300"
                            >
                              <Smartphone className="w-3 h-3 text-indigo-400" />
                              {name}
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* Bulk Actions */}
                <div className="mt-5 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleRun(group.id, 'start')}
                      disabled={isRunning('start')}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg shadow-sm transition"
                    >
                      <Play className="w-3 h-3" />
                      Start All
                    </button>
                    <button
                      onClick={() => handleRun(group.id, 'stop')}
                      disabled={isRunning('stop')}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition"
                    >
                      <Square className="w-3 h-3" />
                      Stop All
                    </button>
                    <button
                      onClick={() => handleRun(group.id, 'restart')}
                      disabled={isRunning('restart')}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Restart All
                    </button>
                  </div>

                  <span className="text-[10px] text-slate-500">Atomic concurrency</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto shadow-2xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="font-bold text-white text-base">
                {editingGroup ? `Edit Group: ${editingGroup.name}` : 'Create Fleet Device Group'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Group Name</label>
                <input
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Staging Fleet A"
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-300">
                    Select Phones ({selectedPhones.length} selected)
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPhones(phones.map((p) => p.id))}
                      className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPhones([])}
                      className="text-[11px] text-slate-500 hover:text-slate-400 font-medium"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="max-h-60 overflow-y-auto p-2 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
                  {phones.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">No virtual phones available to assign.</p>
                  ) : (
                    phones.map((p) => {
                      const checked = selectedPhones.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition text-xs ${
                            checked ? 'bg-indigo-950/40 text-white' : 'hover:bg-slate-900 text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedPhones((prev) =>
                                  checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                                );
                              }}
                              className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="font-semibold">{p.name}</span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-500">{p.status}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !groupName.trim()}
                  className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-xl shadow-md transition"
                >
                  {saving ? 'Saving...' : editingGroup ? 'Update Group' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
