// Tools riset (SPEC 6.8).
import { z } from 'zod';
import { defaultProject, resolveProject, resolveTarget } from '../resolve';
import { zonedToIso } from '../../time';
import { detectChapter, newItems, revisionDue, revisionTitle, splitPoints, type ActionItem } from '../../thesis/supervision';
import { dateStr, insertRow, isErr, pick, updateRow } from './common';
import { fail, type ReadTool, type ToolCtx, type UndoOp, type WriteTool } from './types';

async function projectId(ctx: ToolCtx, name: string | undefined, required: boolean) {
  if (name) return pick(await resolveProject(ctx.db, name), 'project', 'proyek riset', name);
  const id = await defaultProject(ctx.db);
  if (!id && required) return fail('Belum ada proyek riset aktif. Sebutkan proyeknya atau minta pengguna membuatnya.', { field: 'project' });
  return id ? { id, label: 'proyek aktif' } : null;
}

export const getResearchProgress: ReadTool<z.ZodObject<{ project: z.ZodOptional<z.ZodString> }>> = {
  name: 'get_research_progress', module: 'research', permission: 'read',
  description: 'Progres riset: target dan persennya, hari sejak terakhir disentuh, kebutuhan belum terpenuhi, dan bimbingan berikutnya.',
  parameters: z.object({ project: z.string().optional() }),
  async run(ctx, { project }) {
    const p = project ? pick(await resolveProject(ctx.db, project), 'project', 'proyek riset', project) : null;
    if (p && 'ok' in p) return p;
    let tq = ctx.db.from('research_targets').select('id,title,progress,due_date,last_touched_at,project_id');
    let nq = ctx.db.from('research_needs').select('item,status,project_id').neq('status', 'fulfilled');
    if (p) { tq = tq.eq('project_id', p.id); nq = nq.eq('project_id', p.id); }
    const [{ data: projects }, { data: targets }, { data: needs }, { data: sup }] = await Promise.all([
      ctx.db.from('research_projects').select('id,title,status'), tq, nq,
      ctx.db.from('supervisions').select('next_on,supervisor').gte('next_on', ctx.today).order('next_on').limit(1),
    ]);
    const now = ctx.now.getTime();
    return {
      ok: true,
      data: {
        projects, next_supervision: sup?.[0] ?? null, open_needs: needs,
        targets: (targets ?? []).map((t) => ({ ...t, days_untouched: t.last_touched_at ? Math.floor((now - Date.parse(t.last_touched_at)) / 864e5) : null })),
      },
    };
  },
};

const targetParams = z.object({ project: z.string().optional().describe('Bawaan proyek aktif'), title: z.string().min(1).max(160), due_date: dateStr('Tenggat').optional() });
export const addResearchTarget: WriteTool<typeof targetParams, Record<string, unknown>> = {
  name: 'add_research_target', module: 'research', permission: 'write',
  description: 'Tambah target riset (mis. "Draf Bab II selesai 15 Des").',
  parameters: targetParams,
  async prepare(ctx, a) {
    const p = await projectId(ctx, a.project, true);
    if (!p || isErr(p)) return p ?? fail('Proyek tidak ditemukan.');
    return { ok: true, summary: `Target riset: ${a.title}${a.due_date ? ` · ${a.due_date}` : ''}`, resolved: { project_id: p.id, title: a.title, due_date: a.due_date ?? null, last_touched_at: ctx.now.toISOString() } };
  },
  async commit(ctx, r) {
    const res = await insertRow(ctx, 'research_targets', r);
    if (isErr(res)) return res;
    return { ok: true, data: { id: res.id }, undo: { ops: [res.undo] } };
  },
};

const progParams = z.object({ target: z.string().describe('Judul atau id target'), progress: z.number().int().min(0).max(100) });
export const updateResearchProgress: WriteTool<typeof progParams, { id: string; progress: number }> = {
  name: 'update_research_progress', module: 'research', permission: 'write',
  description: 'Perbarui persen progres sebuah target riset (0 sampai 100).',
  parameters: progParams,
  async prepare(ctx, a) {
    const r = pick(await resolveTarget(ctx.db, a.target), 'target', 'target riset', a.target);
    if (isErr(r)) return r;
    const { data } = await ctx.db.from('research_targets').select('progress').eq('id', r.id).maybeSingle();
    return { ok: true, summary: `Progres ${r.label}: ${data?.progress ?? 0}% → ${a.progress}%`, resolved: { id: r.id, progress: a.progress } };
  },
  async commit(ctx, r) {
    const u = await updateRow(ctx, 'research_targets', r.id, { progress: r.progress, last_touched_at: ctx.now.toISOString() });
    if (isErr(u)) return u;
    return { ok: true, data: { id: r.id }, undo: { ops: [u] } };
  },
};

const ideaParams = z.object({ project: z.string().optional(), content: z.string().min(1).max(1000) });
export const addResearchIdea: WriteTool<typeof ideaParams, Record<string, unknown>> = {
  name: 'add_research_idea', module: 'research', permission: 'write',
  description: 'Simpan ide riset lanjutan.',
  parameters: ideaParams,
  async prepare(ctx, a) {
    const p = await projectId(ctx, a.project, false);
    if (p && isErr(p)) return p;
    return { ok: true, summary: `Ide riset: ${a.content}`, resolved: { project_id: p?.id ?? null, content: a.content } };
  },
  async commit(ctx, r) {
    const res = await insertRow(ctx, 'research_ideas', r);
    if (isErr(res)) return res;
    return { ok: true, data: { id: res.id }, undo: { ops: [res.undo] } };
  },
};

const needParams = z.object({ project: z.string().optional(), item: z.string().min(1).max(200) });
export const addResearchNeed: WriteTool<typeof needParams, Record<string, unknown>> = {
  name: 'add_research_need', module: 'research', permission: 'write',
  description: 'Catat kebutuhan riset (data, alat, izin, akses, literatur).',
  parameters: needParams,
  async prepare(ctx, a) {
    const p = await projectId(ctx, a.project, false);
    if (p && isErr(p)) return p;
    const kind = a.item.toLowerCase().match(/\b(data|alat|izin|akses|literatur)\b/)?.[1] ?? null;
    return { ok: true, summary: `Kebutuhan riset: ${a.item}`, resolved: { project_id: p?.id ?? null, item: a.item, kind } };
  },
  async commit(ctx, r) {
    const res = await insertRow(ctx, 'research_needs', r);
    if (isErr(res)) return res;
    return { ok: true, data: { id: res.id }, undo: { ops: [res.undo] } };
  },
};


// Bimbingan jadi tugas (Fase 10 Tahap C, D-85)
const splitParams = z.object({
  supervision: z.string().optional().describe('id bimbingan atau tanggal bimbingan YYYY-MM-DD. Kosong = bimbingan terakhir'),
  items: z.array(z.object({
    text: z.string().min(3).max(200).describe('Satu poin revisi, kalimat perintah singkat'),
    chapter: z.number().int().min(1).max(20).optional().describe('Nomor bab yang dituju bila jelas'),
  })).min(1).max(15).optional().describe('Butir revisi hasil merapikan poin dosen. Kosong = dipecah otomatis dari teks poin bimbingan'),
  due_date: dateStr('Tenggat semua tugas').optional().describe('Bawaan sehari sebelum bimbingan berikutnya, atau seminggu setelah bimbingan'),
});
type SplitResolved = {
  supervision_id: string; label: string; due_date: string;
  items: { text: string; title: string; chapter_id: string | null }[];
  prev_items: ActionItem[]; note: string;
};
export const splitSupervisionToTasks: WriteTool<typeof splitParams, SplitResolved> = {
  name: 'split_supervision_to_tasks', module: 'research', permission: 'write',
  description: 'Pecah poin revisi dari catatan bimbingan menjadi tugas dengan tenggat menjelang bimbingan berikutnya, tertaut ke bab skripsi. Poin yang sudah jadi tugas dilewati.',
  parameters: splitParams,
  async prepare(ctx, a) {
    let q = ctx.db.from('supervisions').select('id,met_on,next_on,supervisor,points,action_items');
    if (a.supervision && /^[0-9a-f-]{36}$/i.test(a.supervision)) q = q.eq('id', a.supervision);
    else if (a.supervision && /^\d{4}-\d{2}-\d{2}$/.test(a.supervision)) q = q.eq('met_on', a.supervision);
    const { data: sup } = await q.order('met_on', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!sup) return fail('Catatan bimbingan tidak ditemukan. Minta pengguna mencatat bimbingan dulu di halaman Riset.', { field: 'supervision' });
    const prev = (Array.isArray(sup.action_items) ? sup.action_items : []) as ActionItem[];
    if (!a.items && prev.some((x) => x.task_id)) {
      return fail('Sebagian poin bimbingan ini sudah jadi tugas. Isi items hanya dengan poin yang belum, supaya tidak ada tugas ganda.', { field: 'items' });
    }
    const raw = a.items?.map((x) => x.text.trim()) ?? splitPoints(sup.points);
    const fresh = newItems(raw, prev);
    if (!raw.length) return fail('Poin bimbingan masih kosong. Minta pengguna menuliskan poin revisinya.', { field: 'items' });
    if (!fresh.length) return fail('Semua poin bimbingan ini sudah dijadikan tugas.', { field: 'items' });
    const pid = await defaultProject(ctx.db);
    const { data: chs } = pid ? await ctx.db.from('thesis_chapters').select('id,number,title').eq('project_id', pid) : { data: [] };
    const chapters = (chs ?? []) as { id: string; number: number; title: string }[];
    const { data: secs } = chapters.length ? await ctx.db.from('thesis_sections').select('chapter_id,number,title').in('chapter_id', chapters.map((c) => c.id)) : { data: [] };
    const given = new Map((a.items ?? []).map((x) => [x.text.trim().toLowerCase(), x.chapter]));
    const items = fresh.map((text) => {
      const n = given.get(text.toLowerCase());
      const chapter_id = (n ? chapters.find((c) => c.number === n)?.id : null) ?? detectChapter(text, chapters, secs ?? []);
      return { text, title: revisionTitle(text), chapter_id };
    });
    const due = a.due_date ?? revisionDue(sup.met_on, sup.next_on, ctx.today);
    const label = `${sup.supervisor ?? 'bimbingan'}${sup.met_on ? ` ${sup.met_on}` : ''}`;
    const skipped = raw.length - fresh.length;
    return {
      ok: true,
      summary: `${items.length} tugas revisi dari ${label} · tenggat ${due}${skipped ? ` · ${skipped} poin sudah jadi tugas` : ''}`,
      resolved: { supervision_id: sup.id, label, due_date: due, items, prev_items: prev, note: `Dari bimbingan ${label}` },
    };
  },
  async commit(ctx, r) {
    const ops: UndoOp[] = [];
    const made: ActionItem[] = [];
    for (const it of r.items) {
      const res = await insertRow(ctx, 'tasks', { title: it.title, kind: 'assignment', priority: 'medium', status: 'todo', due_at: zonedToIso(r.due_date, '23:59'), description: r.note });
      if (isErr(res)) return res;
      ops.push(res.undo);
      made.push({ text: it.text, task_id: res.id, chapter_id: it.chapter_id });
    }
    const keep = r.prev_items.filter((p) => !made.some((m) => m.text.toLowerCase() === p.text.toLowerCase()));
    const u = await updateRow(ctx, 'supervisions', r.supervision_id, { action_items: [...keep, ...made], status: 'open' });
    if (isErr(u)) return u;
    ops.push(u);
    return { ok: true, data: { tasks: made.length }, undo: { ops } };
  },
};

export const researchTools = [getResearchProgress, addResearchTarget, updateResearchProgress, addResearchIdea, addResearchNeed, splitSupervisionToTasks];
