"use client";

import { useEffect, useRef } from "react";

interface SlabKeyframe {
  x: number; // fraction of viewport width (0..1)
  y: number; // fraction of viewport height (0..1)
  w: number; // width in px at 1440px ref
  h: number; // depth in px at 1440px ref
  r: number; // corner radius
  thickness: number;
  angle: number; // isometric rotation in radians
  material: "glass" | "knurled";
  opacity: number;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const cr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
  ctx.lineTo(x + cr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - cr);
  ctx.lineTo(x, y + cr);
  ctx.quadraticCurveTo(x, y, x + cr, y);
  ctx.closePath();
}

/**
 * Full-viewport fixed backdrop matching https://www.lead.bank/:
 * 1) Guaranteed CSS left-white to right-periwinkle atmospheric sweep (never black!)
 * 2) 60fps Retina 2D Canvas rendering scroll-scrubbed 3D extruded frosted-glass &
 *    micro-knurled metallic squircle slabs with warm champagne-peach rim highlights.
 */
export function LeadWebGLBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const veilRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Pre-build a crisp micro-knurled metallic dot pattern tile (matching lead.bank's textured silver slabs)
    const patternCanvas = document.createElement("canvas");
    patternCanvas.width = 10;
    patternCanvas.height = 10;
    const pCtx = patternCanvas.getContext("2d");
    if (pCtx) {
      pCtx.fillStyle = "rgba(255, 255, 255, 0.34)";
      pCtx.beginPath();
      pCtx.arc(2.5, 2.5, 1.05, 0, Math.PI * 2);
      pCtx.arc(7.5, 7.5, 1.05, 0, Math.PI * 2);
      pCtx.fill();
      pCtx.fillStyle = "rgba(99, 91, 255, 0.14)";
      pCtx.beginPath();
      pCtx.arc(2.5, 7.5, 0.85, 0, Math.PI * 2);
      pCtx.arc(7.5, 2.5, 0.85, 0, Math.PI * 2);
      pCtx.fill();
    }
    const knurledPattern = ctx.createPattern(patternCanvas, "repeat");

    let targetScroll = 0;
    let smoothScroll = 0;
    let targetMx = 0;
    let targetMy = 0;
    let smoothMx = 0;
    let smoothMy = 0;

    const onScroll = () => {
      const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      targetScroll = Math.min(1, Math.max(0, window.scrollY / maxS));
      // Sculptures stay alive through the whole scroll story; below the hero they recede slightly
      // (never vanish) and a very light veil keeps body copy readable.
      const vh = Math.max(1, window.innerHeight);
      const heroFade = Math.min(1, Math.max(0, (window.scrollY - vh * 0.35) / (vh * 0.8)));
      canvas.style.opacity = String(1 - heroFade * 0.35);
      if (veilRef.current) veilRef.current.style.opacity = String(heroFade * 0.22);
    };

    const onMove = (e: MouseEvent) => {
      targetMx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 24;
      targetMy = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 18;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    onScroll();
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("mousemove", onMove, { passive: true });

    // 4 Scroll-Scrubbed 3D Keyframe Scenes (5 slabs per scene, bottom-to-top painter's order):
    // Scene A (Hero): Cascading diagonal silver ribbons + luminous milky-white frosted glass squircle puck
    const sceneHero: SlabKeyframe[] = [
      { x: 0.84, y: 0.72, w: 540, h: 185, r: 92, thickness: 28, angle: -0.54, material: "knurled", opacity: 0.96 },
      { x: 0.65, y: 0.49, w: 300, h: 170, r: 68, thickness: 18, angle: -0.48, material: "glass", opacity: 0.72 },
      { x: 0.93, y: 0.43, w: 360, h: 190, r: 78, thickness: 32, angle: -0.54, material: "knurled", opacity: 0.95 },
      { x: 0.69, y: 0.46, w: 196, h: 196, r: 78, thickness: 34, angle: -0.42, material: "glass", opacity: 0.98 },
      { x: 0.92, y: 0.14, w: 265, h: 195, r: 78, thickness: 26, angle: -0.52, material: "knurled", opacity: 0.93 },
    ];

    // Scene B (Flex Platform): 5-layer vertically stacked translucent isometric squircle tower on right
    const sceneStack: SlabKeyframe[] = [
      { x: 0.82, y: 0.68, w: 410, h: 225, r: 88, thickness: 22, angle: -0.52, material: "glass", opacity: 0.75 },
      { x: 0.82, y: 0.59, w: 410, h: 225, r: 88, thickness: 22, angle: -0.52, material: "knurled", opacity: 0.82 },
      { x: 0.82, y: 0.50, w: 410, h: 225, r: 88, thickness: 22, angle: -0.52, material: "glass", opacity: 0.85 },
      { x: 0.82, y: 0.41, w: 410, h: 225, r: 88, thickness: 22, angle: -0.52, material: "knurled", opacity: 0.88 },
      { x: 0.82, y: 0.32, w: 410, h: 225, r: 88, thickness: 24, angle: -0.52, material: "glass", opacity: 0.94 },
    ];

    // Scene C (Products Pill Accordion): Paired horizontal frosted capsules with warm champagne rims
    const sceneCapsules: SlabKeyframe[] = [
      { x: 0.64, y: 0.34, w: 255, h: 98, r: 49, thickness: 18, angle: 0.0, material: "glass", opacity: 0.82 },
      { x: 0.87, y: 0.34, w: 255, h: 98, r: 49, thickness: 18, angle: 0.0, material: "knurled", opacity: 0.84 },
      { x: 0.72, y: 0.52, w: 265, h: 98, r: 49, thickness: 18, angle: 0.0, material: "glass", opacity: 0.86 },
      { x: 0.66, y: 0.70, w: 285, h: 102, r: 51, thickness: 20, angle: 0.0, material: "glass", opacity: 0.90 },
      { x: 0.91, y: 0.69, w: 120, h: 102, r: 46, thickness: 18, angle: 0.0, material: "glass", opacity: 0.82 },
    ];

    // Scene D (Get Started cURL API): Soft diffused stacked cylinder silhouette near center-left
    const sceneCylinder: SlabKeyframe[] = [
      { x: 0.44, y: 0.62, w: 205, h: 150, r: 75, thickness: 18, angle: -0.15, material: "glass", opacity: 0.22 },
      { x: 0.44, y: 0.53, w: 205, h: 150, r: 75, thickness: 18, angle: -0.15, material: "glass", opacity: 0.24 },
      { x: 0.44, y: 0.44, w: 205, h: 150, r: 75, thickness: 18, angle: -0.15, material: "glass", opacity: 0.26 },
      { x: 0.44, y: 0.35, w: 205, h: 150, r: 75, thickness: 18, angle: -0.15, material: "glass", opacity: 0.28 },
      { x: 0.44, y: 0.26, w: 205, h: 150, r: 75, thickness: 18, angle: -0.15, material: "glass", opacity: 0.30 },
    ];

    function drawExtrudedSlab(s: SlabKeyframe, vw: number, vh: number, scaleFactor: number, timeSec: number, idx: number) {
      const floatY = Math.sin(timeSec * 1.1 + idx * 1.15) * 6;
      const cx = s.x * vw + smoothMx * (0.35 + idx * 0.12);
      const cy = s.y * vh + floatY + smoothMy * (0.3 + idx * 0.1);
      const w = s.w * scaleFactor;
      const h = s.h * scaleFactor;
      const r = s.r * scaleFactor;
      const thick = s.thickness * scaleFactor;

      ctx!.save();
      ctx!.globalAlpha = s.opacity;

      // 1. Soft diffused Stripe-Blurple & Slate-Navy cast shadow underneath
      ctx!.save();
      ctx!.translate(cx - 10, cy + thick + 18);
      ctx!.rotate(s.angle);
      ctx!.scale(1, 0.76);
      drawRoundedRectPath(ctx!, -w * 0.5, -h * 0.5, w, h, r);
      ctx!.fillStyle = "rgba(50, 50, 93, 0.12)";
      ctx!.shadowColor = "rgba(50, 50, 93, 0.20)";
      ctx!.shadowBlur = 42;
      ctx!.fill();
      ctx!.restore();

      // 2. Extruded 3D side bevel layers (bottom -> top) in Stripe Blurple-Cyan-Coral tones
      const layers = 7;
      for (let l = layers; l >= 1; l--) {
        const dy = (l / layers) * thick;
        ctx!.save();
        ctx!.translate(cx, cy + dy);
        ctx!.rotate(s.angle);
        ctx!.scale(1, 0.78);
        drawRoundedRectPath(ctx!, -w * 0.5, -h * 0.5, w, h, r);

        const sideGrad = ctx!.createLinearGradient(-w * 0.5, -h * 0.5, w * 0.5, h * 0.5);
        if (s.material === "glass") {
          sideGrad.addColorStop(0, "rgba(255, 232, 224, 0.90)"); // Stripe coral-blush left bevel
          sideGrad.addColorStop(0.45, "rgba(224, 246, 255, 0.78)"); // Stripe cyan mist
          sideGrad.addColorStop(1, "rgba(165, 160, 255, 0.62)"); // Stripe soft blurple
        } else {
          sideGrad.addColorStop(0, "#FFD8CC"); // Sherbet coral rim
          sideGrad.addColorStop(0.4, "#C5C0FF"); // Soft blurple
          sideGrad.addColorStop(1, "#8C85FF"); // Rich blurple shadow edge
        }
        ctx!.fillStyle = sideGrad;
        ctx!.fill();
        ctx!.restore();
      }

      // 3. Top sculpted face
      ctx!.save();
      ctx!.translate(cx, cy);
      ctx!.rotate(s.angle);
      ctx!.scale(1, 0.78);
      drawRoundedRectPath(ctx!, -w * 0.5, -h * 0.5, w, h, r);

      if (s.material === "glass") {
        // Luminous milky-white translucent frosted quartz glass puck
        const topGrad = ctx!.createRadialGradient(
          -w * 0.16,
          -h * 0.18,
          w * 0.04,
          0,
          0,
          w * 0.68,
        );
        topGrad.addColorStop(0, "rgba(255, 255, 255, 0.98)");
        topGrad.addColorStop(0.55, "rgba(245, 248, 255, 0.88)");
        topGrad.addColorStop(1, "rgba(224, 231, 255, 0.74)");
        ctx!.fillStyle = topGrad;
        ctx!.fill();
      } else {
        // Brushed Stripe Blurple-Lavender-Cyan satin plate + micro-knurled mesh
        const metalGrad = ctx!.createLinearGradient(-w * 0.5, -h * 0.5, w * 0.5, h * 0.5);
        metalGrad.addColorStop(0, "#ECEBFF");
        metalGrad.addColorStop(0.48, "#CFCBFF");
        metalGrad.addColorStop(1, "#B8DCFF");
        ctx!.fillStyle = metalGrad;
        ctx!.fill();

        if (knurledPattern) {
          ctx!.save();
          ctx!.clip();
          ctx!.fillStyle = knurledPattern;
          ctx!.fillRect(-w * 0.5, -h * 0.5, w, h);
          ctx!.restore();
          drawRoundedRectPath(ctx!, -w * 0.5, -h * 0.5, w, h, r);
        }
      }

      // 4. Stripe Iridescent Cyan, White & Sherbet-Coral Specular Rim Highlight!
      const rimGrad = ctx!.createLinearGradient(-w * 0.5, -h * 0.4, w * 0.5, h * 0.5);
      rimGrad.addColorStop(0, "#FFFFFF");
      rimGrad.addColorStop(0.32, "#FFC9B8"); // Stripe sherbet coral rim
      rimGrad.addColorStop(0.68, "#B8F3FF"); // Stripe cyan rim
      rimGrad.addColorStop(1, "rgba(255, 255, 255, 0.8)");
      ctx!.strokeStyle = rimGrad;
      ctx!.lineWidth = 2.3;
      ctx!.stroke();

      ctx!.restore();
      ctx!.restore();
    }

    let rafId = 0;
    const render = (now: number) => {
      const t = now * 0.001;
      smoothScroll += (targetScroll - smoothScroll) * 0.085;
      smoothMx += (targetMx - smoothMx) * 0.06;
      smoothMy += (targetMy - smoothMy) * 0.06;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const scaleFactor = Math.min(1.15, Math.max(0.62, vw / 1400));

      ctx.clearRect(0, 0, vw, vh);

      // Blend smoothly across the 4 scroll keyframes
      const sc = smoothScroll;
      const tAB = smoothstep(0.06, 0.26, sc);
      const tBC = smoothstep(0.32, 0.50, sc);
      const tCD = smoothstep(0.56, 0.72, sc);

      for (let i = 0; i < 5; i++) {
        const a = sceneHero[i]!;
        const b = sceneStack[i]!;
        const c = sceneCapsules[i]!;
        const d = sceneCylinder[i]!;

        // Progressive interpolation A -> B -> C -> D
        const ab: SlabKeyframe = {
          x: lerp(a.x, b.x, tAB),
          y: lerp(a.y, b.y, tAB),
          w: lerp(a.w, b.w, tAB),
          h: lerp(a.h, b.h, tAB),
          r: lerp(a.r, b.r, tAB),
          thickness: lerp(a.thickness, b.thickness, tAB),
          angle: lerp(a.angle, b.angle, tAB),
          material: tAB < 0.5 ? a.material : b.material,
          opacity: lerp(a.opacity, b.opacity, tAB),
        };
        const abc: SlabKeyframe = {
          x: lerp(ab.x, c.x, tBC),
          y: lerp(ab.y, c.y, tBC),
          w: lerp(ab.w, c.w, tBC),
          h: lerp(ab.h, c.h, tBC),
          r: lerp(ab.r, c.r, tBC),
          thickness: lerp(ab.thickness, c.thickness, tBC),
          angle: lerp(ab.angle, c.angle, tBC),
          material: tBC < 0.5 ? ab.material : c.material,
          opacity: lerp(ab.opacity, c.opacity, tBC),
        };
        const finalSlab: SlabKeyframe = {
          x: lerp(abc.x, d.x, tCD),
          y: lerp(abc.y, d.y, tCD),
          w: lerp(abc.w, d.w, tCD),
          h: lerp(abc.h, d.h, tCD),
          r: lerp(abc.r, d.r, tCD),
          thickness: lerp(abc.thickness, d.thickness, tCD),
          angle: lerp(abc.angle, d.angle, tCD),
          material: tCD < 0.5 ? abc.material : d.material,
          opacity: lerp(abc.opacity, d.opacity, tCD),
        };

        drawExtrudedSlab(finalSlab, vw, vh, scaleFactor, t, i);
      }

      // Warm champagne & pure-white sparkling micro-bokeh particles on right side
      for (let p = 0; p < 9; p++) {
        const px = vw * (0.52 + 0.44 * ((Math.sin(p * 73.1) + 1) * 0.5));
        const py = ((vh * ((p * 0.137 + t * (0.018 + (p % 3) * 0.005)) % 1)) + vh) % vh;
        const rad = 1.6 + (p % 3) * 1.1;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, rad * 4);
        glow.addColorStop(0, "rgba(255, 246, 232, 0.85)");
        glow.addColorStop(1, "rgba(255, 246, 232, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, rad * 4, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

  return (
    <div className="fixed inset-0 w-screen h-screen z-0 pointer-events-none overflow-hidden lead-atmosphere-bg">
      <canvas ref={canvasRef} className="w-full h-full block" aria-hidden="true" />
      <div ref={veilRef} className="absolute inset-0 bg-white" style={{ opacity: 0 }} aria-hidden="true" />
    </div>
  );
}
