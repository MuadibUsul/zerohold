"use client";

import { useEffect, useRef } from "react";

/**
 * Lead Bank (lead.bank / Lusion) inspired 3D isometric kinetic geometric sculpture:
 * Unobstructed CAD viewport rendering stacked architectural ledger slabs,
 * #635BFF electric ultramarine orbital rail, and live 99.6% / 0.4% split nodes.
 */
export function LeadKineticSculpture() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let pointerX = 0;
    let pointerY = 0;

    const handleMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.5;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 0.35;
    };
    window.addEventListener("mousemove", handleMove, { passive: true });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const cssW = rect.width || 440;
      const cssH = rect.height || 185;
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    function project3D(
      x: number,
      y: number,
      z: number,
      rotY: number,
      rotX: number,
      cx: number,
      cy: number,
    ) {
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const x1 = x * cosY - z * sinY;
      const z1 = x * sinY + z * cosY;

      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const y2 = y * cosX - z1 * sinX;
      const z2 = y * sinX + z1 * cosX;

      const fov = 460;
      const scale = fov / (fov + z2 + 120);
      return {
        px: cx + x1 * scale,
        py: cy + y2 * scale,
        scale,
      };
    }

    function drawSlab(
      c: CanvasRenderingContext2D,
      yCenter: number,
      hw: number,
      hh: number,
      hd: number,
      rotY: number,
      rotX: number,
      cx: number,
      cy: number,
      strokeColor: string,
      fillColor: string,
      lw = 1.35,
    ) {
      const verts = [
        [-hw, yCenter - hh, -hd],
        [hw, yCenter - hh, -hd],
        [hw, yCenter - hh, hd],
        [-hw, yCenter - hh, hd],
        [-hw, yCenter + hh, -hd],
        [hw, yCenter + hh, -hd],
        [hw, yCenter + hh, hd],
        [-hw, yCenter + hh, hd],
      ].map(([vx, vy, vz]) => project3D(vx!, vy!, vz!, rotY, rotX, cx, cy));

      c.beginPath();
      c.moveTo(verts[0]!.px, verts[0]!.py);
      c.lineTo(verts[1]!.px, verts[1]!.py);
      c.lineTo(verts[2]!.px, verts[2]!.py);
      c.lineTo(verts[3]!.px, verts[3]!.py);
      c.closePath();
      c.fillStyle = fillColor;
      c.fill();

      const edges: Array<[number, number]> = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ];
      c.strokeStyle = strokeColor;
      c.lineWidth = lw;
      for (const [a, b] of edges) {
        c.beginPath();
        c.moveTo(verts[a]!.px, verts[a]!.py);
        c.lineTo(verts[b]!.px, verts[b]!.py);
        c.stroke();
      }
    }

    const render = (time: number) => {
      const t = time * 0.001;
      const rect = canvas.getBoundingClientRect();
      const w = rect.width || 440;
      const h = rect.height || 185;
      const cx = w * 0.5;
      const cy = h * 0.54;

      ctx.clearRect(0, 0, w, h);

      // Ambient #635BFF center glow
      const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, 130);
      grad.addColorStop(0, "rgba(43, 10, 255, 0.14)");
      grad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const rotY = 0.65 + Math.sin(t * 0.55) * 0.25 + pointerX;
      const rotX = 0.5 + Math.cos(t * 0.4) * 0.06 + pointerY;

      // Orbiting #635BFF telemetry ellipse
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const ang = (i / 72) * Math.PI * 2;
        const p = project3D(
          Math.cos(ang) * 145,
          Math.sin(ang * 2 + t) * 7,
          Math.sin(ang) * 105,
          rotY * 0.6,
          rotX,
          cx,
          cy,
        );
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      }
      ctx.strokeStyle = "rgba(43, 10, 255, 0.36)";
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // 3 Stacked Isometric Architectural Slabs
      const slabs = [
        { y: 34, size: 76, h: 7, active: false },
        { y: 2, size: 64, h: 8, active: true },
        { y: -30, size: 50, h: 7, active: false },
      ];

      slabs.forEach((s, idx) => {
        const dy = Math.sin(t * 1.5 + idx * 0.9) * 3;
        drawSlab(
          ctx,
          s.y + dy,
          s.size,
          s.h,
          s.size,
          rotY + idx * 0.1,
          rotX,
          cx,
          cy,
          s.active ? "#635BFF" : "rgba(7, 2, 29, 0.34)",
          s.active ? "rgba(43, 10, 255, 0.14)" : "rgba(255, 255, 255, 0.88)",
          s.active ? 1.7 : 1.15,
        );
      });

      // Flowing atomic split packets + crisp labels
      const nodes = [
        { offset: 0, label: "99.6% → COLD WALLET", primary: true },
        { offset: Math.PI, label: "0.4% → TECH RAIL", primary: false },
      ];
      for (const n of nodes) {
        const ang = t * 0.8 + n.offset;
        const pt = project3D(
          Math.cos(ang) * 145,
          Math.sin(ang * 2 + t) * 7,
          Math.sin(ang) * 105,
          rotY * 0.6,
          rotX,
          cx,
          cy,
        );
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = n.primary ? "#635BFF" : "#0A2540";
        ctx.fill();

        ctx.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.fillStyle = n.primary ? "#635BFF" : "#0A2540";
        const textX = pt.px > cx ? pt.px - 96 : pt.px + 8;
        ctx.fillText(n.label, textX, pt.py - 7);
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block select-none"
      aria-label="3D Zero-Custody Atomic Split Kinetic Sculpture"
    />
  );
}
