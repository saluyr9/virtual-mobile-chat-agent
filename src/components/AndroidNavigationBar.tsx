/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ChevronLeft, Circle, Square } from 'lucide-react';

interface AndroidNavigationBarProps {
  deviceOnline: boolean;
  onSendKeyEvent: (keycode: number) => void;
}

export const AndroidNavigationBar: React.FC<AndroidNavigationBarProps> = ({
  deviceOnline,
  onSendKeyEvent,
}) => {
  return (
    <nav
      className="relative z-30 h-11 w-full flex items-center justify-around px-8 bg-black/95 border-t border-slate-900 select-none shrink-0"
      aria-label="Android System Navigation"
    >
      {/* Back Button (KEYCODE_BACK = 4) */}
      <button
        onClick={() => onSendKeyEvent(4)}
        disabled={!deviceOnline}
        className="w-14 h-9 flex items-center justify-center text-white/70 hover:text-white disabled:opacity-30 active:scale-90 transition-transform focus:outline-none"
        title="Back (KEYCODE_BACK: 4)"
        aria-label="Back"
      >
        <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
      </button>

      {/* Home Button (KEYCODE_HOME = 3) */}
      <button
        onClick={() => onSendKeyEvent(3)}
        disabled={!deviceOnline}
        className="w-14 h-9 flex items-center justify-center text-white/70 hover:text-white disabled:opacity-30 active:scale-90 transition-transform focus:outline-none"
        title="Home (KEYCODE_HOME: 3)"
        aria-label="Home"
      >
        <Circle className="w-4 h-4 fill-white/60 text-white/70" />
      </button>

      {/* Recents App Switcher (KEYCODE_APP_SWITCH = 187) */}
      <button
        onClick={() => onSendKeyEvent(187)}
        disabled={!deviceOnline}
        className="w-14 h-9 flex items-center justify-center text-white/70 hover:text-white disabled:opacity-30 active:scale-90 transition-transform focus:outline-none"
        title="Recent Apps (KEYCODE_APP_SWITCH: 187)"
        aria-label="Recent Apps"
      >
        <Square className="w-4 h-4 rounded-sm stroke-[2.5]" />
      </button>
    </nav>
  );
};
