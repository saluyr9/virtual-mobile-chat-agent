/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Terminal, X, RefreshCw, Link2, CheckCircle2, AlertCircle, Send, Trash2 } from 'lucide-react';

interface AdbTerminalModalProps {
  isOpen: boolean;
  deviceOnline: boolean;
  deviceId: string | null;
  onClose: () => void;
  onRefreshDevices: () => Promise<void>;
}

export const AdbTerminalModal: React.FC<AdbTerminalModalProps> = ({
  isOpen,
  deviceOnline,
  deviceId,
  onClose,
  onRefreshDevices,
}) => {
  const [connectHost, setConnectHost] = useState('127.0.0.1');
  const [connectPort, setConnectPort] = useState('5555');
  const [connectLog, setConnectLog] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);

  // Shell state
  const [command, setCommand] = useState('');
  const [shellLogs, setShellLogs] = useState<{ cmd: string; output: string; success: boolean }[]>([]);
  const [isRunningCmd, setIsRunningCmd] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [shellLogs]);

  if (!isOpen) return null;

  const handleConnect = async () => {
    setIsConnecting(true);
    setConnectLog(`Executing "adb connect ${connectHost}:${connectPort}"...`);
    try {
      const res = await fetch('/api/adb/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: connectHost, port: connectPort }),
      });
      const data = await res.json();
      setConnectLog(data.output || (data.success ? 'Connected successfully' : data.error));
      await onRefreshDevices();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setConnectLog('Connection error: ' + msg);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleRunCommand = async (cmdToRun: string) => {
    const trimmed = cmdToRun.trim();
    if (!trimmed) return;

    setIsRunningCmd(true);
    setCommand('');

    try {
      const res = await fetch('/api/adb/shell', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: trimmed, deviceId }),
      });
      const data = await res.json();
      setShellLogs(prev => [
        ...prev,
        {
          cmd: trimmed,
          output: data.output || data.error || (data.success ? 'Success' : 'No output'),
          success: data.success,
        },
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setShellLogs(prev => [
        ...prev,
        { cmd: trimmed, output: 'API Error: ' + msg, success: false },
      ]);
    } finally {
      setIsRunningCmd(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in select-none">
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col h-[85vh] overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Terminal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Real ADB Console & Target Manager</h2>
              <p className="text-[11px] text-slate-400">
                {deviceOnline ? `Connected target: ${deviceId || 'device'}` : 'No target connected (Android Offline)'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Connect Target Bar */}
        <div className="p-3 border-b border-slate-800 bg-slate-950/60 flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-300 whitespace-nowrap">adb connect</span>
          <input
            type="text"
            value={connectHost}
            onChange={e => setConnectHost(e.target.value)}
            placeholder="Target Host/IP"
            className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
          />
          <input
            type="text"
            value={connectPort}
            onChange={e => setConnectPort(e.target.value)}
            placeholder="5555"
            className="w-18 h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={handleConnect}
            disabled={isConnecting}
            className="px-3 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1 transition-colors"
          >
            {isConnecting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Connect'}
          </button>
          <button
            onClick={() => onRefreshDevices()}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white"
            title="Refresh attached devices"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {connectLog && (
          <div className="px-4 py-1.5 bg-black/40 border-b border-slate-800/80 text-[11px] font-mono text-indigo-300">
            {connectLog}
          </div>
        )}

        {/* Shell Console Output (Real ADB stdout/stderr) */}
        <div className="flex-1 overflow-y-auto p-4 bg-black font-mono text-xs space-y-2 select-text">
          <div className="text-slate-500 pb-1 border-b border-zinc-900">
            ADB Shell Terminal — Commands execute directly on target device via "adb -s [target] shell"
          </div>

          {shellLogs.map((log, idx) => (
            <div key={idx} className="space-y-1">
              <div className="text-indigo-400 font-semibold">$ {log.cmd}</div>
              <pre
                className={`p-2 rounded bg-zinc-950/80 whitespace-pre-wrap leading-relaxed ${
                  log.success ? 'text-emerald-400/90' : 'text-red-400'
                }`}
              >
                {log.output}
              </pre>
            </div>
          ))}

          {isRunningCmd && <div className="text-zinc-500 animate-pulse">Running adb shell...</div>}
          <div ref={bottomRef} />
        </div>

        {/* Quick Command Pills */}
        <div className="p-2 border-t border-slate-800 bg-slate-950 flex gap-1.5 overflow-x-auto scrollbar-none">
          {['getprop sys.boot_completed', 'getprop ro.product.model', 'pm list packages -3', 'df -h', 'ps -A'].map(cmd => (
            <button
              key={cmd}
              onClick={() => handleRunCommand(cmd)}
              disabled={!deviceOnline}
              className="px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-slate-300 hover:text-white hover:border-indigo-500 disabled:opacity-40 whitespace-nowrap transition-colors"
            >
              {cmd}
            </button>
          ))}
          <button
            onClick={() => setShellLogs([])}
            className="ml-auto p-1 text-slate-500 hover:text-red-400"
            title="Clear Terminal"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Command Input */}
        <form
          onSubmit={e => {
            e.preventDefault();
            handleRunCommand(command);
          }}
          className="p-3 border-t border-slate-800 bg-slate-900/90 flex items-center gap-2"
        >
          <span className="text-emerald-400 font-bold">$</span>
          <input
            type="text"
            value={command}
            onChange={e => setCommand(e.target.value)}
            placeholder={deviceOnline ? 'Enter shell command (e.g. getprop, logcat -d, pm list packages)...' : 'Connect target device to enable shell'}
            disabled={!deviceOnline}
            className="flex-1 bg-transparent text-xs font-mono text-white focus:outline-none placeholder:text-slate-600 disabled:opacity-40"
          />
          <button
            type="submit"
            disabled={!deviceOnline || !command.trim() || isRunningCmd}
            className="p-2 rounded-lg bg-emerald-600 text-black hover:bg-emerald-500 disabled:opacity-40 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
};
