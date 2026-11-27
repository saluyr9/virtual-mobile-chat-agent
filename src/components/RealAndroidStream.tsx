/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect, useState } from 'react';
import { RealAndroidDevice } from '../types/android';
import { authService } from '../services/authService';

interface RealAndroidStreamProps {
  deviceOnline: boolean;
  device: RealAndroidDevice | null;
  onConnectTarget?: (host: string, port: string) => Promise<void>;
  isConnecting?: boolean;
  connectionError?: string | null;
}

export const RealAndroidStream: React.FC<RealAndroidStreamProps> = ({
  deviceOnline,
  device,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [touchState, setTouchState] = useState<{ startX: number; startY: number; startTime: number } | null>(null);
  const [streamFps, setStreamFps] = useState<number>(0);

  // Resolution of target Android display
  const [androidResolution, setAndroidResolution] = useState<{ width: number; height: number }>({
    width: device?.resolution.width || 1080,
    height: device?.resolution.height || 2400,
  });

  const wsRef = useRef<WebSocket | null>(null);

  // Setup WebSocket frame receiver
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = authService.getToken() || '';
    const wsUrl = `${protocol}//${window.location.host}/ws/stream${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    let ws: WebSocket | null = null;
    let fpsInterval: NodeJS.Timeout | null = null;

    let framesThisSecond = 0;
    fpsInterval = setInterval(() => {
      setStreamFps(framesThisSecond);
      framesThisSecond = 0;
    }, 1000);

    const connectWebSocket = () => {
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        if (device?.id) {
          ws?.send(JSON.stringify({ type: 'set_target', deviceId: device.id }));
        }
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          framesThisSecond++;
          const blob = new Blob([event.data], { type: 'image/png' });
          const img = new Image();
          const url = URL.createObjectURL(blob);
          img.onload = () => {
            const canvas = canvasRef.current;
            if (canvas) {
              const ctx = canvas.getContext('2d');
              if (ctx) {
                if (canvas.width !== img.width || canvas.height !== img.height) {
                  canvas.width = img.width;
                  canvas.height = img.height;
                  setAndroidResolution({ width: img.width, height: img.height });
                }
                ctx.drawImage(img, 0, 0);
              }
            }
            URL.revokeObjectURL(url);
          };
          img.src = url;
        }
      };

      ws.onclose = () => {
        setTimeout(connectWebSocket, 2000);
      };
    };

    connectWebSocket();

    return () => {
      if (fpsInterval) clearInterval(fpsInterval);
      if (ws) ws.close();
    };
  }, [device?.id]);

  // Touch Coordinates Calculation (scaled to Android hardware resolution)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!deviceOnline) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = androidResolution.width / rect.width;
    const scaleY = androidResolution.height / rect.height;

    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    setTouchState({ startX: x, startY: y, startTime: performance.now() });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!deviceOnline || !touchState) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = androidResolution.width / rect.width;
    const scaleY = androidResolution.height / rect.height;

    const endX = (e.clientX - rect.left) * scaleX;
    const endY = (e.clientY - rect.top) * scaleY;
    const duration = performance.now() - touchState.startTime;

    const deltaX = Math.abs(endX - touchState.startX);
    const deltaY = Math.abs(endY - touchState.startY);

    if (deltaX < 15 && deltaY < 15) {
      // Tap event
      sendWebSocketInput({
        type: 'touch_tap',
        x: Math.round(endX),
        y: Math.round(endY),
        deviceId: device?.id,
      });
    } else {
      // Swipe gesture
      sendWebSocketInput({
        type: 'touch_swipe',
        x1: Math.round(touchState.startX),
        y1: Math.round(touchState.startY),
        x2: Math.round(endX),
        y2: Math.round(endY),
        duration: Math.round(Math.min(1500, Math.max(100, duration))),
        deviceId: device?.id,
      });
    }

    setTouchState(null);
  };

  const sendWebSocketInput = (payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    } else {
      fetch('/api/adb/input/touch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authService.getAuthHeaders() },
        body: JSON.stringify(payload),
      }).catch(() => {});
    }
  };

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center bg-black overflow-hidden select-none">
      {/* REAL ANDROID SCREEN CANVAS */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        className={`w-full h-full object-contain cursor-pointer transition-opacity duration-300 ${
          deviceOnline ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Verified Online Telemetry Banner */}
      {deviceOnline && device && (
        <div className="absolute top-2 right-2 px-2.5 py-1 rounded-md bg-black/70 backdrop-blur-md text-[10px] font-mono text-emerald-400 border border-emerald-500/30 flex items-center gap-2 z-20 pointer-events-none">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          <span>{device.model} (Android {device.androidVersion})</span>
          <span className="text-slate-400">•</span>
          <span>{streamFps} FPS</span>
        </div>
      )}
    </div>
  );
};
