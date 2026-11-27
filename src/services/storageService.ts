/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const STORAGE_KEY_LAST_TARGET = 'virtual_master_last_adb_target';

export const storageService = {
  getLastTarget(): { host: string; port: string } {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_LAST_TARGET);
      if (saved) return JSON.parse(saved);
    } catch {}
    return { host: '', port: '5555' };
  },

  saveLastTarget(host: string, port: string) {
    try {
      localStorage.setItem(STORAGE_KEY_LAST_TARGET, JSON.stringify({ host, port }));
    } catch {}
  },
};
