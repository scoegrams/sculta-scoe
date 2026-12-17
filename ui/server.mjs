#!/usr/bin/env node
// Sculta Stack — tiny zero-dependency local server for the HyperCard-style UI.
// Usage: node ui/server.mjs [port]
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "bin", "sculta.mjs");
const outRoot = join(here, "out");
const dataFile = join(here, "data", "stack.json");
const port = Number(process.argv[2] || process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".png": "image/png", ".svg": "image/svg+xml", ".glb": "model/gltf-binary",
  ".json": "application/json",
};

function json(res, code, body) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = "";
    req.on("data", (c) => { s += c; if (s.length > 2_000_000) reject(new Error("too large")); });
    req.on("end", () => resolve(s));
    req.on("error", reject);
  });
}

function runSculta(code, { view, scene, strict, unit }) {
  return new Promise(async (resolve) => {
    const id = String(Date.now());
    const dir = join(outRoot, id);
    await mkdir(dir, { recursive: true });
    const args = [cli, "eval"];
    if (strict) args.push("--strict");
    if (scene) args.push("--scene");
    if (unit && unit !== "m") args.push("--unit", unit);
    args.push("--view", view || "quad", "--out", join(dir, "model.glb"),
      "--render", join(dir, "preview.png"), "--draw", join(dir, "blueprint.svg"));
    await writeFile(join(dir, "code.sculta"), code);
    await writeFile(join(dir, "opts.json"), JSON.stringify({ view: view || "quad", scene: !!scene, strict: !!strict, unit: unit || "m" }));
    const p = spawn(process.execPath, args, { cwd: dir });
    let text = "";
    p.stdout.on("data", (d) => (text += d));
    p.stderr.on("data", (d) => (text += d));
    p.on("close", async (exit) => { await writeFile(join(dir, "log.txt"), text); resolve({ id, exit, text, dir }); });
    p.stdin.end(code);
  });
}

/* ---------- Ask: natural language -> Sculta-Pipe via a local LM Studio model ---------- */
let specCache = "";
function getSpec() {
  if (specCache) return Promise.resolve(specCache);
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [cli, "spec"]);
    let s = ""; p.stdout.on("data", (d) => (s += d)); p.on("close", () => resolve((specCache = s.trim())));
  });
}

function lmBase(url) {
  const u = new URL(url || "http://127.0.0.1:1234");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) throw new Error("LM Studio URL must be on this machine (localhost).");
  return u.origin;
}

const SYSTEM_RULES = `You write Sculta-Pipe scripts that build watertight 3D models. Reply with ONE script inside a single \`\`\`sculta code block and nothing else (no explanation).
Rules:
- Z-up. Primitives are centered at the origin unless placed with at=(x,y,z) or z0=Z.
- If the user gives real dimensions (inches, mm, cm), start the script with units("in") / units("mm") / units("cm") and use those numbers directly.
- Name every part you want kept, e.g. hook = ... Use _tmp names for helpers.
- Cut holes with cutters taller than the target. Batch repeated cuts with at=[...].
- text3d("TEXT", height=, depth=) is centered on its at= point and sits half-embedded; raise it so it protrudes.
- To bend a pipe or hook use tube([(x,y,z),...], r=) with a polyline, or arc_tube(center=(x,y,z), rx=, rz=, start=, end=, r=). Use many points for a smooth curve, e.g. [(r*cos(a), 0, r*sin(a)) for a in ...] via a list comprehension over range().
- Give parts sensible mat("name", color=(r,g,b), metallic=, roughness=) materials.
- Keep the model one watertight solid per named part. Prefer simple, robust operations.`;

const EXAMPLE = `Common mistakes to avoid: do NOT output JSON, Python, OpenSCAD or Blender code. Every statement is "name = mesh | op | op". mat(), cut(), add(), bevel() are ops that come after a "|" and a mesh. Never start a line with "{" or "def" unless defining a macro. Angles are radians in sin/cos but degrees in rot().

Example 1. Request: a 4 inch coat hook with the word CLAUDE on the plate.
\`\`\`sculta
units("in")
plate = box(1.8, 0.25, 4)
  | mat("brass", color=(0.8, 0.6, 0.25), metallic=0.9, roughness=0.3)
  | bevel(vertical, 0.1, segs=3)
  | cut(cyl(0.12, 1, axis=y), at=[(0, 0, 1.6), (0, 0, -1.6)])
  | add(tube([(0, -0.1, -0.9)] + [(0, -1.0 - 0.45 * sin(pi * i / 12), -0.45 - 0.45 * cos(pi * i / 12)) for i in range(13)] + [(0, -1.0, 0.25)], r=0.13))
  | add(text3d("CLAUDE", height=0.26, depth=0.08, rot=(90, 0, 0)), at=(0, -0.14, 1.0))
\`\`\`

Example 2. Request: a 60 mm round medallion with the letter S.
\`\`\`sculta
units("mm")
coin = cyl(30, 4, segs=64)
  | mat("gold", color=(0.9, 0.72, 0.25), metallic=1.0, roughness=0.3)
  | add(pipe(30, 26, 2, segs=64), at=(0, 0, 3))
  | add(text3d("S", height=18, depth=3), at=(0, 0, 2))
\`\`\`

Example 3. Request: a keychain tag with a hole and the name SAM.
\`\`\`sculta
units("mm")
tag = box(50, 22, 4)
  | mat("enamel", color=(0.85, 0.2, 0.3), metallic=0.1, roughness=0.4)
  | bevel(vertical, 5, segs=4)
  | cut(cyl(3, 10), at=(-20, 0, 0))
  | add(text3d("SAM", height=8, depth=1.2), at=(4, 0, 2))
\`\`\`

Example 4. Request: a tall vase.
\`\`\`sculta
units("mm")
vase = revolve([(0, 0), (30, 0), (42, 35), (24, 75), (18, 95), (25, 110), (0, 110)], segs=48)
  | mat("clay", color=(0.75, 0.45, 0.3), metallic=0.0, roughness=0.7)
  | smooth(35)
\`\`\``;

function extractCode(text) {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const m = clean.match(/```(?:sculta|pipe|python|text)?\s*\n([\s\S]*?)```/);
  return (m ? m[1] : clean).trim();
}

async function askLM({ base, model, messages }) {
  const r = await fetch(`${base}/v1/chat/completions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 2000, stream: false }),
    signal: AbortSignal.timeout(300000),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || j?.error || `LM Studio error ${r.status}`);
  return j.choices?.[0]?.message?.content || "";
}

async function askSculta(body) {
  const base = lmBase(body.lmUrl);
  const spec = await getSpec();
  const system = `${SYSTEM_RULES}\n\nLanguage reference:\n${spec}\n\n${EXAMPLE}`;
  const messages = [{ role: "system", content: system }];
  if (body.current && body.edit) messages.push({ role: "user", content: `Current script:\n\`\`\`sculta\n${body.current}\n\`\`\`\nModify it as follows. Reply with the full updated script.\n${body.prompt}` });
  else messages.push({ role: "user", content: body.prompt });
  const log = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const reply = await askLM({ base, model: body.model, messages });
    const code = extractCode(reply);
    messages.push({ role: "assistant", content: reply });
    const r = await runSculta(code, { view: body.view || "quad", scene: true, strict: true, unit: body.unit });
    const ok = r.exit === 0 && /^OK\b/.test(r.text.trim());
    log.push({ attempt, ok, note: ok ? "built and verified watertight" : r.text.trim().split("\n").slice(0, 3).join(" | ") });
    if (ok) {
      const b = `/out/${r.id}`;
      return { ok: true, code, attempts: attempt, log, id: r.id, text: r.text.trim(),
        png: `${b}/preview.png`, glb: `${b}/model.glb`, svg: `${b}/blueprint.svg` };
    }
    messages.push({ role: "user", content: `That script failed with:\n${r.text.trim().slice(0, 1200)}\nFix it and reply with the full corrected script in one \`\`\`sculta block.` });
  }
  return { ok: false, attempts: 3, log, error: "The model could not produce a valid script in 3 tries. Try a simpler request or a bigger model." };
}

const EXPORTS = { glb: "--out", step: "--out", "3mf": "--out", stl: "--out", obj: "--out", blend: "--out", svg: "--draw", png: "--render" };

function exportStep(id, format) {
  return new Promise(async (resolve) => {
    if (!/^\d+$/.test(id) || !(format in EXPORTS)) return resolve({ ok: false, text: "Bad export request." });
    const dir = join(outRoot, id);
    let code, opts;
    try {
      code = await readFile(join(dir, "code.sculta"), "utf8");
      opts = JSON.parse(await readFile(join(dir, "opts.json"), "utf8"));
    } catch { return resolve({ ok: false, text: "Step not found." }); }
    const file = `export.${format}`;
    const args = [cli, "eval", "--strict"];
    if (opts.scene) args.push("--scene");
    if (opts.unit && opts.unit !== "m") args.push("--unit", opts.unit);
    args.push("--view", opts.view || "iso", EXPORTS[format], join(dir, file));
    const p = spawn(process.execPath, args, { cwd: dir });
    let text = "";
    p.stdout.on("data", (d) => (text += d));
    p.stderr.on("data", (d) => (text += d));
    p.on("close", (exit) => resolve({ ok: exit === 0 && existsSync(join(dir, file)), text: text.trim(), url: `/out/${id}/${file}`, name: `sculta-${id}.${format}` }));
    p.stdin.end(code);
  });
}

async function api(req, res, url) {
  if (url.pathname === "/api/run" && req.method === "POST") {
    const body = JSON.parse(await readBody(req) || "{}");
    if (!body.code || typeof body.code !== "string") return json(res, 400, { error: "No script." });
    const r = await runSculta(body.code, {
      view: body.view, scene: body.scene !== false, strict: body.strict !== false, unit: body.unit,
    });
    const ok = r.exit === 0;
    const base = `/out/${r.id}`;
    return json(res, 200, {
      ok, id: r.id, text: r.text.trim(),
      png: existsSync(join(r.dir, "preview.png")) ? `${base}/preview.png` : null,
      glb: existsSync(join(r.dir, "model.glb")) ? `${base}/model.glb` : null,
      svg: existsSync(join(r.dir, "blueprint.svg")) ? `${base}/blueprint.svg` : null,
    });
  }
  if (url.pathname === "/api/models") {
    try {
      const r = await fetch(`${lmBase(url.searchParams.get("url"))}/v1/models`, { signal: AbortSignal.timeout(5000) });
      const j = await r.json();
      return json(res, 200, { ok: true, models: (j.data || []).map((m) => m.id).filter((id) => !/embed/i.test(id)) });
    } catch (e) { return json(res, 200, { ok: false, models: [], error: "LM Studio is not reachable. Start its local server." }); }
  }
  if (url.pathname === "/api/ask" && req.method === "POST") {
    const body = JSON.parse(await readBody(req) || "{}");
    if (!body.prompt || !body.model) return json(res, 400, { ok: false, error: "Need a prompt and a model." });
    try { return json(res, 200, await askSculta(body)); }
    catch (e) { return json(res, 200, { ok: false, error: String(e.message || e) }); }
  }
  if (url.pathname === "/api/export" && req.method === "POST") {
    const body = JSON.parse(await readBody(req) || "{}");
    return json(res, 200, await exportStep(String(body.id || ""), String(body.format || "")));
  }
  if (url.pathname === "/api/stack") {
    if (req.method === "GET") {
      try { return json(res, 200, JSON.parse(await readFile(dataFile, "utf8"))); }
      catch { return json(res, 200, { prompts: [], scripts: [] }); }
    }
    if (req.method === "POST") {
      const body = JSON.parse(await readBody(req) || "{}");
      await mkdir(dirname(dataFile), { recursive: true });
      await writeFile(dataFile, JSON.stringify(body, null, 2));
      return json(res, 200, { ok: true });
    }
  }
  if (url.pathname === "/api/gallery") {
    const items = [];
    if (existsSync(outRoot)) {
      for (const id of (await readdir(outRoot)).filter((d) => /^\d+$/.test(d)).sort().slice(-60)) {
        const d = join(outRoot, id);
        if (!existsSync(join(d, "preview.png"))) continue;
        let code = "", log = "", opts = {};
        try { code = await readFile(join(d, "code.sculta"), "utf8"); } catch {}
        try { log = await readFile(join(d, "log.txt"), "utf8"); } catch {}
        try { opts = JSON.parse(await readFile(join(d, "opts.json"), "utf8")); } catch {}
        items.push({ id, code, opts, summary: (log.split("\n").find((l) => l.startsWith("- ")) || "").slice(0, 120),
          png: `/out/${id}/preview.png`, glb: `/out/${id}/model.glb`, svg: `/out/${id}/blueprint.svg` });
      }
    }
    return json(res, 200, { items });
  }
  return json(res, 404, { error: "Not found" });
}

async function serveFile(res, root, rel) {
  const full = normalize(join(root, rel));
  if (full !== root && !full.startsWith(root + sep)) { res.writeHead(403); return res.end(); }
  try {
    const s = await stat(full);
    if (!s.isFile()) throw new Error("nf");
    res.writeHead(200, { "content-type": MIME[extname(full)] || "application/octet-stream" });
    res.end(await readFile(full));
  } catch { res.writeHead(404); res.end("Not found"); }
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);
    if (url.pathname.startsWith("/out/")) return await serveFile(res, outRoot, url.pathname.slice(5));
    return await serveFile(res, here, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
  } catch (e) { json(res, 500, { error: String(e.message || e) }); }
}).listen(port, "127.0.0.1", () => console.log(`Sculta Stack running at http://127.0.0.1:${port}`));
