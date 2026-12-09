'use client';
import { PenLine, Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cancelWritingAction, endWritingAction, startWritingAction } from '@/app/(dashboard)/riset/skripsi/actions';
import type { WritingStats } from '@/lib/thesis/writing';
import { formatMinutes } from '@/lib/thesis/writing';

type Ch = { id: string; label: string };
type Running = { id: string; chapter_id: string | null; started_at: string; planned_minutes: number | null };

const DAY = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Sesi fokus menulis gaya pomodoro (D-84). Waktu mulai tersimpan di server, jadi timer tetap benar
 * walau halaman dimuat ulang atau dibuka dari perangkat lain.
 */
export function WritingPanel({ projectId, chapters, running, stats, suggestChapter }: {
  projectId: string; chapters: Ch[]; running: Running | null; stats: WritingStats; suggestChapter: string | null;
}) {
  return (
    <section className="card p-4" aria-labelledby="writing-title">
      <h2 id="writing-title" className="mb-3 flex items-center gap-1.5 text-[13px] text-muted"><PenLine size={15} aria-hidden="true" />Sesi menulis</h2>
      {running ? <RunningView running={running} chapters={chapters} /> : <StartForm projectId={projectId} chapters={chapters} suggest={suggestChapter} />}
      <WeekStats stats={stats} />
    </section>
  );
}

function StartForm({ projectId, chapters, suggest }: { projectId: string; chapters: Ch[]; suggest: string | null }) {
  return (
    <form action={startWritingAction} className="flex flex-col gap-3">
      <input type="hidden" name="project_id" value={projectId} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label>
          <span className="label">Bab yang dikerjakan</span>
          <select name="chapter_id" className="input" defaultValue={suggest ?? ''}>
            <option value="">Umum (tanpa bab)</option>
            {chapters.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <fieldset>
          <legend className="label">Lama fokus</legend>
          <div className="flex gap-2">
            {[25, 50, 90].map((m) => (
              <label key={m} className="relative">
                <input type="radio" name="planned_minutes" value={m} defaultChecked={m === 25} className="peer sr-only" />
                <span className="btn peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:text-accent peer-focus-visible:outline peer-focus-visible:outline-2">{m} m</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <button className="btn btn-primary self-start"><Timer size={16} aria-hidden="true" />Mulai menulis</button>
    </form>
  );
}

function RunningView({ running, chapters }: { running: Running; chapters: Ch[] }) {
  const start = Date.parse(running.started_at);
  const planned = (running.planned_minutes ?? 25) * 60;
  const [now, setNow] = useState(() => Date.now());
  const buzzed = useRef(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = Math.max(0, Math.floor((now - start) / 1000));
  const over = sec >= planned;
  useEffect(() => {
    if (over && !buzzed.current) { buzzed.current = true; try { navigator.vibrate?.([200, 100, 200]); } catch { /* tidak didukung */ } }
  }, [over]);
  const shown = over ? sec : planned - sec;
  const label = `${sec >= 3600 || shown >= 3600 ? `${Math.floor(shown / 3600)}:` : ''}${pad(Math.floor((shown % 3600) / 60))}:${pad(shown % 60)}`;
  const pct = Math.min(100, Math.round((sec / planned) * 100));
  const chapter = chapters.find((c) => c.id === running.chapter_id)?.label ?? 'Umum';
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[13px] font-semibold">{chapter}</p>
        <p className="num font-display text-[40px] font-extrabold leading-tight" aria-live="off" suppressHydrationWarning>{label}</p>
        <p role="status" className={`text-[12px] ${over ? 'font-semibold text-accent' : 'text-muted'}`}>
          {over ? `Waktu fokus ${running.planned_minutes ?? 25} menit selesai. Istirahat sebentar, lalu catat hasilnya.` : `sisa dari ${running.planned_minutes ?? 25} menit fokus`}
        </p>
        <span className="mt-2 block h-1.5 rounded-full bg-track" aria-hidden="true"><span className="block h-1.5 rounded-full bg-accent" style={{ width: `${pct}%` }} suppressHydrationWarning /></span>
      </div>
      <form action={endWritingAction} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={running.id} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <label>
            <span className="label">Kata tambahan</span>
            <input name="words_added" inputMode="numeric" className="input num" placeholder="mis. 350" autoComplete="off" />
          </label>
          <label>
            <span className="label">Catatan singkat</span>
            <input name="note" maxLength={1000} className="input" placeholder="Selesai draf 1.2, besok rapikan sitasi" autoComplete="off" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primary">Selesai dan simpan</button>
          <button formAction={cancelWritingAction} formNoValidate className="text-[13px] font-semibold text-muted hover:text-negative"
            onClick={(e) => { if (!confirm('Batalkan sesi ini tanpa menyimpan?')) e.preventDefault(); }}>Batalkan sesi</button>
        </div>
        <p className="text-[12px] text-muted">Kata tambahan langsung ditambahkan ke jumlah kata bab. Boleh dikosongkan bila sesi ini untuk membaca atau merapikan.</p>
      </form>
    </div>
  );
}

function WeekStats({ stats }: { stats: WritingStats }) {
  const max = Math.max(1, ...stats.days.map((d) => d.minutes));
  return (
    <div className="mt-4 border-t border-line pt-3">
      <div className="grid grid-cols-3 gap-2 text-center">
        <div><p className="num font-display text-[18px] font-extrabold">{formatMinutes(stats.weekMinutes)}</p><p className="text-[12px] text-muted">menulis pekan ini</p></div>
        <div><p className="num font-display text-[18px] font-extrabold">{stats.weekWords.toLocaleString('id-ID')}</p><p className="text-[12px] text-muted">kata pekan ini</p></div>
        <div><p className="num font-display text-[18px] font-extrabold">{stats.streakDays}<span className="ml-1 text-[12px] font-semibold text-muted">hari</span></p><p className="text-[12px] text-muted">{stats.wroteToday || !stats.streakDays ? 'streak' : 'streak, lanjutkan hari ini'}</p></div>
      </div>
      <ol className="mt-3 grid grid-cols-7 items-end gap-1.5" aria-label="Menit menulis per hari pekan ini">
        {stats.days.map((d, i) => (
          <li key={d.date} className="flex flex-col items-center gap-1" title={`${DAY[i]}: ${formatMinutes(d.minutes)}`}>
            <span className="flex h-12 w-full items-end rounded-md bg-track">
              <span className="block w-full rounded-md bg-accent" style={{ height: `${d.minutes ? Math.max(8, Math.round((d.minutes / max) * 100)) : 0}%` }} />
            </span>
            <span className="text-[11px] text-muted">{DAY[i]}<span className="sr-only">: {formatMinutes(d.minutes)}</span></span>
          </li>
        ))}
      </ol>
    </div>
  );
}
