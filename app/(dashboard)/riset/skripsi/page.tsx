import { CalendarClock, Flag } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckItem } from '@/components/skripsi/CheckItem';
import { StatusSelect } from '@/components/skripsi/StatusSelect';
import { WritingPanel } from '@/components/skripsi/WritingPanel';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, PageHeader, Section } from '@/components/ui/Section';
import { db, getResearchProjects } from '@/lib/data';
import { formatDayMonth } from '@/lib/format';
import { chapterProgress, countdownLabel, daysSinceTouched, nextMilestone, STATUS_LABEL, STATUS_TONE, thesisProgress } from '@/lib/thesis/board';
import { loadThesis, loadWriting, readingsPerChapter, supervisionItems } from '@/lib/thesis/store';
import { writingStats } from '@/lib/thesis/writing';
import { ROMAN } from '@/lib/thesis/template';
import { todayIso } from '@/lib/time';
import { addSectionAction, installTemplateAction } from './actions';

export const metadata: Metadata = { title: 'Ruang Skripsi' };

const K = '?kembali=/riset/skripsi';
const IDLE_DAYS = 7;
const withYear = (d: string, today: string) => `${formatDayMonth(d)}${d.slice(0, 4) !== today.slice(0, 4) ? ` ${d.slice(0, 4)}` : ''}`;

export default async function SkripsiPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await db();
  const today = todayIso();
  const projects = await getResearchProjects(s);
  const project = projects.find((p) => p.id === sp.proyek) ?? projects.find((p) => p.status === 'active') ?? projects[0];

  if (!project) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <PageHeader title="Ruang Skripsi" back={{ href: '/riset', label: 'Riset' }} />
        <div className="card"><EmptyState>Buat proyek riset dulu, misalnya &quot;Skripsi&quot;, lalu kembali ke sini untuk memasang kerangka bab TA.</EmptyState></div>
        <Link href={`/catat/proyek${K}`} className="btn btn-primary self-start">Buat proyek riset</Link>
      </div>
    );
  }

  const [{ chapters, sections, milestones, extras }, writing, supItems, litCount] = await Promise.all([loadThesis(s, project.id), loadWriting(s, new Date()), supervisionItems(s), readingsPerChapter(s)]);
  // poin revisi bimbingan yang belum selesai, per bab dan seluruhnya (D-85)
  const openItems = [...supItems.entries()].flatMap(([sid, xs]) => xs.filter((x) => !x.done).map((x) => ({ ...x, sid })));
  const openByChapter = new Map<string, number>();
  for (const x of openItems) if (x.chapter_id) openByChapter.set(x.chapter_id, (openByChapter.get(x.chapter_id) ?? 0) + 1);
  const wStats = writingStats(writing.sessions, today);
  const pid = `&project_id=${project.id}`;
  const percent = thesisProgress(chapters, sections);
  const next = nextMilestone(milestones, today);
  const undated = milestones.filter((m) => !m.done_at && !m.due_date).length;
  const extrasDone = extras.filter((e) => e.done_at).length;
  // subbab terbuka hanya untuk bab yang sedang dikerjakan, atau bab pertama yang belum disetujui
  const working = chapters.filter((c) => ['drafting', 'review', 'revising'].includes(c.status)).map((c) => c.id);
  const openIds = new Set(working.length ? working : chapters.filter((c) => c.status !== 'approved').slice(0, 1).map((c) => c.id));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Ruang Skripsi" back={{ href: '/riset', label: 'Riset' }} />
      {projects.length > 1 && (
        <p className="px-1 text-[12px] text-muted">Proyek: {projects.map((p, i) => (
          <span key={p.id}>{i > 0 && ', '}{p.id === project.id ? <span className="font-semibold text-fg">{p.title}</span> : <Link href={`/riset/skripsi?proyek=${p.id}`} className="font-semibold text-accent">{p.title}</Link>}</span>
        ))}</p>
      )}

      {!chapters.length && !milestones.length ? (
        <section className="card p-4">
          <h2 className="h-section mb-1">{project.title}</h2>
          <p className="mb-3 text-[13px] text-muted">Pasang kerangka laporan TA Prodi SPIG UPI: Bab I sampai V beserta subbabnya, peta jalan proposal sampai revisi, dan daftar periksa bagian pelengkap. Semuanya bisa diubah setelah dipasang.</p>
          <form action={installTemplateAction}>
            <input type="hidden" name="project_id" value={project.id} />
            <button className="btn btn-primary">Pasang templat TA SPIG</button>
          </form>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <section className="card p-4" aria-label="Kemajuan skripsi">
            <p className="text-[13px] text-muted">{project.title}</p>
            <p className="num font-display text-[26px] font-extrabold">{percent}%</p>
            <span className="mt-1 block h-2 rounded-full bg-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Kemajuan seluruh bab">
              <span className="block h-2 rounded-full bg-accent" style={{ width: `${percent}%` }} />
            </span>
            <p className="mt-2 text-[12px] text-muted">{chapters.filter((c) => c.status === 'approved').length} dari {chapters.length} bab disetujui · pelengkap {extrasDone}/{extras.length}</p>
          </section>
          <section className="card flex flex-col gap-1 p-4" aria-label="Tahapan terdekat">
            <p className="flex items-center gap-1.5 text-[13px] text-muted"><CalendarClock size={15} aria-hidden="true" />Tahapan terdekat</p>
            {next ? (
              <>
                <p className={`num font-display text-[26px] font-extrabold ${next.daysLeft < 0 ? 'text-negative' : ''}`}>{countdownLabel(next.daysLeft)}</p>
                <p className="text-[13px]"><span className="font-semibold">{next.milestone.title}</span> · {withYear(next.milestone.due_date!, today)}</p>
              </>
            ) : <p className="text-[13px]">{undated ? `${undated} tahapan belum bertanggal. Isi tanggalnya supaya hitung mundur muncul.` : 'Semua tahapan selesai.'}</p>}
          </section>
        </div>
      )}

      {chapters.length > 0 && (
        <WritingPanel projectId={project.id} running={writing.running} stats={wStats}
          chapters={chapters.map((c) => ({ id: c.id, label: `Bab ${ROMAN[c.number] ?? c.number} ${c.title}` }))}
          suggestChapter={(chapters.find((c) => ['drafting', 'revising'].includes(c.status)) ?? chapters.find((c) => c.status !== 'approved'))?.id ?? null} />
      )}

      {(chapters.length > 0 || milestones.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Section title="Papan bab" add={{ href: `/catat/bab${K}${pid}&number=${Math.max(0, ...chapters.map((c) => c.number)) + 1}`, label: 'Tambah bab' }}>
            {chapters.length ? (
              <div className="flex flex-col gap-3">
                {chapters.map((c) => {
                  const own = sections.filter((x) => x.chapter_id === c.id);
                  const prog = chapterProgress(c, sections);
                  const idle = c.status !== 'approved' ? daysSinceTouched(c, today) : null;
                  return (
                    <article key={c.id} className="card overflow-hidden">
                      <div className="flex items-start justify-between gap-3 px-4 pt-3">
                        <Link href={`/catat/bab/${c.id}${K}`} className="min-w-0 py-1 hover:text-accent">
                          <span className="block text-[12px] font-semibold text-muted">Bab {ROMAN[c.number] ?? c.number}</span>
                          <span className="block text-[15px] font-semibold">{c.title}</span>
                        </Link>
                        <Chip tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Chip>
                      </div>
                      <div className="px-4 pb-2">
                        <span className="mt-1 block h-1.5 rounded-full bg-track" role="progressbar" aria-valuenow={prog} aria-valuemin={0} aria-valuemax={100} aria-label={`Kemajuan Bab ${c.number}`}>
                          <span className="block h-1.5 rounded-full bg-accent" style={{ width: `${prog}%` }} />
                        </span>
                        <p className="mt-1 text-[12px] text-muted">
                          {prog}%{c.word_count ? ` · ${c.word_count.toLocaleString('id-ID')}${c.word_target ? ` dari ${c.word_target.toLocaleString('id-ID')}` : ''} kata` : ''}
                          {idle != null && <span className={idle > IDLE_DAYS ? 'text-warn-fg' : ''}> · {idle === 0 ? 'disentuh hari ini' : `${idle} hari tidak disentuh`}</span>}
                          {litCount.get(c.id) ? ` · ${litCount.get(c.id)} literatur` : ''}
                          {openByChapter.get(c.id) ? <span className="font-semibold text-warn-fg"> · {openByChapter.get(c.id)} poin revisi</span> : null}
                        </p>
                      </div>
                      {own.length > 0 && (
                        <details open={openIds.has(c.id)} className="group border-t border-line">
                        <summary className="flex min-h-11 cursor-pointer items-center px-4 text-[12px] font-semibold text-muted">
                          {own.length} subbab · {own.filter((x) => x.status === 'approved').length} disetujui
                        </summary>
                        <ul className="rows border-t border-line">
                          {own.map((x) => (
                            <li key={x.id} className="flex items-center justify-between gap-2 pl-4 pr-2">
                              <Link href={`/catat/subbab/${x.id}${K}`} className="min-w-0 flex-1 py-2.5 text-[13px] hover:text-accent">
                                {x.number && <span className="num mr-1.5 text-muted">{x.number}</span>}{x.title}
                              </Link>
                              <StatusSelect kind="section" id={x.id} status={x.status} label={x.title} />
                            </li>
                          ))}
                        </ul>
                        </details>
                      )}
                      <form action={addSectionAction} className="flex gap-2 border-t border-line p-2">
                        <input type="hidden" name="chapter_id" value={c.id} />
                        <label htmlFor={`sub-${c.id}`} className="sr-only">Subbab baru di Bab {c.number}</label>
                        <input id={`sub-${c.id}`} name="title" required maxLength={200} autoComplete="off" className="input min-h-10 flex-1 text-[14px]" placeholder={c.number === 2 ? 'Dasar teori baru' : 'Subbab baru'} />
                        <button className="btn min-h-10 shrink-0">Tambah</button>
                      </form>
                    </article>
                  );
                })}
              </div>
            ) : <div className="card"><EmptyState>Belum ada bab.</EmptyState></div>}
          </Section>

          <div className="flex flex-col gap-4">
            <Section title="Peta jalan" add={{ href: `/catat/tahapan${K}${pid}&sort=${milestones.length}`, label: 'Tambah tahapan' }}>
              {milestones.length ? (
                <div className="card rows overflow-hidden">
                  {milestones.map((m) => {
                    const d = m.due_date && !m.done_at ? Math.round((Date.parse(m.due_date) - Date.parse(today)) / 86400_000) : null;
                    return (
                      <CheckItem key={m.id} kind="milestone" id={m.id} title={m.title} done={!!m.done_at} href={`/catat/tahapan/${m.id}${K}`}
                        detail={m.due_date ? withYear(m.due_date, today) : 'Tanggal belum diisi'}
                        right={d != null ? <Chip tone={d < 0 ? 'danger' : d <= 14 ? 'warn' : 'neutral'}>{countdownLabel(d)}</Chip> : m.kind === 'defense' && !m.done_at ? <Flag size={16} className="text-muted" aria-label="Target akhir" /> : undefined} />
                    );
                  })}
                </div>
              ) : <div className="card"><EmptyState>Belum ada tahapan.</EmptyState></div>}
            </Section>
            {openItems.length > 0 && (
              <Section title="Poin revisi terbuka">
                <div className="card rows overflow-hidden">
                  {openItems.slice(0, 8).map((x, i) => (
                    <Link key={`${x.task_id ?? x.sid}-${i}`} href={x.task_id ? `/catat/tugas/${x.task_id}${K}` : `/catat/bimbingan/${x.sid}${K}`} className="block px-4 py-2.5 hover:bg-bg">
                      <span className="block text-[14px]">{x.text}</span>
                      <span className="block text-[12px] text-muted">{x.chapter_label ?? 'Tanpa bab'}</span>
                    </Link>
                  ))}
                </div>
                {openItems.length > 8 && <p className="mt-2 px-1 text-[12px] text-muted">{openItems.length - 8} poin lain ada di halaman Kuliah sebagai tugas.</p>}
              </Section>
            )}
            <Section title="Bagian pelengkap" add={{ href: `/catat/pelengkap${K}${pid}`, label: 'Tambah bagian pelengkap' }}>
              {extras.length ? (
                <div className="card rows overflow-hidden">
                  {extras.map((e) => <CheckItem key={e.id} kind="extra" id={e.id} title={e.title} done={!!e.done_at} href={`/catat/pelengkap/${e.id}${K}`} />)}
                </div>
              ) : <div className="card"><EmptyState>Belum ada daftar periksa.</EmptyState></div>}
            </Section>
            {chapters.length < 5 && (
              <form action={installTemplateAction} className="px-1">
                <input type="hidden" name="project_id" value={project.id} />
                <button className="text-[13px] font-semibold text-accent">Lengkapi bab yang belum ada dari templat TA SPIG</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
