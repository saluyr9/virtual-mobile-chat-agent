/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { authService, UserProfile, UserRole } from '../services/authService';
import { Shield, UserPlus, Users, Trash2, Key, Check, X, AlertCircle } from 'lucide-react';

interface UserManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
}

export const UserManagementModal: React.FC<UserManagementModalProps> = ({
  isOpen,
  onClose,
  currentUser,
}) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // New user form
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('operator');
  const [creating, setCreating] = useState(false);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const list = await authService.listUsers();
      setUsers(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchUsers();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!newEmail.trim() || newPassword.length < 10) {
      setError('Email is required and password must be at least 10 characters.');
      return;
    }
    setCreating(true);
    try {
      await authService.createUser(newEmail.trim(), newPassword, newRole);
      setSuccessMsg(`User ${newEmail} created successfully.`);
      setNewEmail('');
      setNewPassword('');
      setNewRole('operator');
      fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to create user');
    } finally {
      setCreating(false);
    }
  };

  const handleRoleChange = async (userId: string, role: UserRole) => {
    setError(null);
    try {
      await authService.updateUserRole(userId, role);
      setSuccessMsg('User role updated successfully.');
      fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to update role');
    }
  };

  const handleDeleteUser = async (userId: string, email: string) => {
    if (!confirm(`Are you sure you want to delete user ${email}?`)) return;
    setError(null);
    try {
      await authService.deleteUser(userId);
      setSuccessMsg(`User ${email} removed.`);
      fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to delete user');
    }
  };

  const isOwner = currentUser?.role === 'owner';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden p-6 sm:p-8 flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">User &amp; Role-Based Access Control</h2>
              <p className="text-xs text-slate-400">
                Manage accounts, assign roles (Owner, Admin, Operator, Viewer), and inspect permissions.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="my-3 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="my-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto py-4 space-y-6">
          {/* Create User Form */}
          <div className="p-4 rounded-2xl bg-slate-800/40 border border-slate-800 space-y-3">
            <h3 className="text-xs font-bold text-white flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-indigo-400" />
              Add New Platform User
            </h3>
            <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="email"
                required
                placeholder="User Email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="col-span-1 sm:col-span-1 px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="password"
                required
                placeholder="Password (min 10)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="col-span-1 sm:col-span-1 px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="col-span-1 sm:col-span-1 px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-xl text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="viewer">Viewer (Read-only)</option>
                <option value="operator">Operator (Controls/Power)</option>
                <option value="admin">Admin (Fleet/Backups)</option>
                {isOwner && <option value="owner">Owner (Full Control)</option>}
              </select>
              <button
                type="submit"
                disabled={creating}
                className="col-span-1 sm:col-span-1 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{creating ? 'Adding...' : 'Add User'}</span>
              </button>
            </form>
          </div>

          {/* User List Table */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-300">Registered Platform Users ({users.length})</h3>
            <div className="border border-slate-800 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800/60 text-slate-400 font-semibold border-b border-slate-800">
                  <tr>
                    <th className="p-3">User</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Permissions</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-800/30 transition">
                        <td className="p-3 font-medium text-white flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-emerald-400" />
                          <span>{u.email}</span>
                          {isSelf && (
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                              You
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          {isOwner && !isSelf ? (
                            <select
                              value={u.role}
                              onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                              className="px-2 py-1 text-[11px] rounded bg-slate-800 border border-slate-700 text-slate-200 focus:outline-none focus:border-indigo-500"
                            >
                              <option value="owner">Owner</option>
                              <option value="admin">Admin</option>
                              <option value="operator">Operator</option>
                              <option value="viewer">Viewer</option>
                            </select>
                          ) : (
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase ${
                                u.role === 'owner'
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : u.role === 'admin'
                                  ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                                  : u.role === 'operator'
                                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                                  : 'bg-slate-700/50 text-slate-300'
                              }`}
                            >
                              {u.role}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-[11px] text-slate-400">
                          {u.role === 'owner' && 'Full administrator, user management, and security keys'}
                          {u.role === 'admin' && 'Manage fleet devices, groups, networks, backups'}
                          {u.role === 'operator' && 'Direct device controls, app launch, execute AI tasks'}
                          {u.role === 'viewer' && 'Read-only stream view & diagnostics'}
                        </td>
                        <td className="p-3 text-right">
                          {isOwner && !isSelf && (
                            <button
                              onClick={() => handleDeleteUser(u.id, u.email)}
                              className="p-1 text-slate-500 hover:text-red-400 transition"
                              title="Delete user"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
