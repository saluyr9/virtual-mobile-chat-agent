/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  X,
  Activity,
  ShieldCheck,
  Server,
  Smartphone,
  Cpu,
  Layers,
  Terminal,
} from 'lucide-react';
import { PipelineTestResult } from '../types/android';
import { deviceService } from '../services/deviceService';

interface PipelineTestModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PipelineTestModal: React.FC<PipelineTestModalProps> = ({ isOpen, onClose }) => {
  const [testResult, setTestResult] = useState<PipelineTestResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  if (!isOpen) return null;

  const handleRunTest = async () => {
    setIsRunning(true);
    const res = await deviceService.testFullPipeline();
    setTestResult(res);
    setIsRunning(false);
  };

  const getStatusBadge = (status: 'PASS' | 'FAIL' | 'NOT_TESTED') => {
    switch (status) {
      case 'PASS':
        return (
          <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 text-[10px] font-mono font-bold flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> PASS
          </span>
        );
      case 'FAIL':
        return (
          <span className="px-2 py-0.5 rounded bg-red-950 text-red-400 border border-red-800 text-[10px] font-mono font-bold flex items-center gap-1">
            <XCircle className="w-3 h-3" /> FAIL
          </span>
        );
      case 'NOT_TESTED':
        return (
          <span className="px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800 text-[10px] font-mono font-medium flex items-center gap-1">
            <Clock className="w-3 h-3" /> NOT TESTED
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 animate-in fade-in select-none">
      <div className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-slate-100">
        {/* Header */}
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-teal-500/10 text-teal-400 border border-teal-500/20">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold text-white uppercase tracking-wider">
                Full Android Connection Test Pipeline
              </h2>
              <p className="text-[10px] text-slate-400">
                End-to-End Diagnostic of Agent, Docker, Redroid, ADB, Screen & Input
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-3.5">
          {/* Action trigger banner */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-white">Execute Live Pipeline Test</div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Probes every stage between this browser, Web Controller, and your external Linux Android server.
              </p>
            </div>
            <button
              onClick={handleRunTest}
              disabled={isRunning}
              className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all shadow shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
              {isRunning ? 'Testing Pipeline...' : 'Run Pipeline Test'}
            </button>
          </div>

          {/* Test Summary when available */}
          {testResult && (
            <div className={`p-3 rounded-xl border text-xs space-y-1 ${testResult.overallSuccess ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-300' : 'bg-slate-950 border-slate-800 text-slate-300'}`}>
              <div className="flex items-center justify-between font-bold">
                <span>Test Result: {testResult.overallSuccess ? 'ALL PASSED' : 'DIAGNOSTIC COMPLETE'}</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {new Date(testResult.timestamp).toLocaleTimeString()}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">{testResult.summary}</p>
            </div>
          )}

          {/* Individual Test Steps */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300 px-0.5">
              9 Required Test Stages:
            </div>

            {testResult?.steps ? (
              testResult.steps.map((step, idx) => (
                <div
                  key={step.id || idx}
                  className="p-3 rounded-xl bg-slate-950/80 border border-slate-850 space-y-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {idx + 1}. {step.name}
                    </span>
                    {getStatusBadge(step.status)}
                  </div>
                  <p className="text-[11px] text-slate-400">{step.description}</p>
                  <div className="p-2 rounded bg-black/60 font-mono text-[10px] text-slate-300 flex items-center justify-between">
                    <span className="truncate">{step.details}</span>
                    {step.latencyMs !== undefined && (
                      <span className="text-slate-500 ml-2 shrink-0">{step.latencyMs}ms</span>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                Click "Run Pipeline Test" above to execute the real diagnostic probe.
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
