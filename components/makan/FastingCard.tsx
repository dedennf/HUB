import Link from 'next/link';
import { Chip } from '@/components/ui/Chip';
import { endFastAction, startFastAction } from '@/app/(dashboard)/makan/actions';
import { formatDuration, PROTOCOLS, type FastingProtocol, type FastingView } from '@/lib/nutrition/fasting';
import { zonedParts } from '@/lib/time';

const clock = (iso: string) => zonedParts(iso).time.replace(':', '.');
const protocolLabel = (p: FastingProtocol) => (p === 'custom' ? 'Jadwal sendiri' : PROTOCOLS[p].label);

function Ring({ progress, size, children }: { progress: number; size: number; children: React.ReactNode }) {
  const r = size / 2 - 7, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-track)" strokeWidth="9" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-accent)" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${Math.max(0.01, progress) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/** Kartu puasa: hitung mundur jendela makan atau lama puasa yang berjalan (D-76). `compact` untuk Beranda. */
export function FastingCard({ view, protocol, compact = false }: { view: Exclude<FastingView, { mode: 'off' }>; protocol: FastingProtocol; compact?: boolean }) {
  const size = compact ? 92 : 116;
  const big = compact ? 'text-[17px]' : 'text-[22px]';
  let ring: React.ReactNode, chip: React.ReactNode, title: string, detail: string, action: React.ReactNode = null;

  if (view.mode === 'fasting') {
    const done = view.elapsedMin >= view.targetMin;
    ring = <><span className={`font-display ${big} font-extrabold tabular-nums`}>{formatDuration(view.elapsedMin)}</span><span className="text-[12px] text-muted">dari {formatDuration(view.targetMin)}</span></>;
    chip = done ? <Chip tone="ok">Target puasa tercapai</Chip> : <Chip tone="info">Sedang puasa</Chip>;
    title = `${protocolLabel(protocol)} · buka ${clock(view.opensAt)}`;
    detail = done ? 'Akhiri puasa saat mulai makan.' : `Mulai ${clock(view.sinceIso)}. Air putih tetap boleh.`;
    action = <form action={endFastAction}><button className={`btn ${done ? 'btn-primary' : ''}`}>Akhiri puasa</button></form>;
  } else if (view.mode === 'eating') {
    ring = <><span className={`font-display ${big} font-extrabold tabular-nums`}>{formatDuration(view.remainingMin)}</span><span className="text-[12px] text-muted">lagi</span></>;
    chip = <Chip tone="ok">Jendela makan terbuka</Chip>;
    title = `${protocolLabel(protocol)} · tutup ${clock(view.closesAt)}`;
    detail = 'Puasa dimulai otomatis saat jendela tutup.';
    action = <form action={startFastAction}><button className="btn">Mulai puasa sekarang</button></form>;
  } else {
    ring = <><span className={`font-display ${big} font-extrabold tabular-nums`}>{clock(view.opensAt)}</span><span className="text-[12px] text-muted">jendela buka</span></>;
    chip = <Chip>Di luar jendela makan</Chip>;
    title = `${protocolLabel(protocol)} · puasa belum tercatat`;
    detail = 'Puasa otomatis tercatat mulai jendela tutup berikutnya. Mulai manual kalau sudah berhenti makan.';
    action = <form action={startFastAction}><button className="btn btn-primary">Mulai puasa</button></form>;
  }
  const progress = view.mode === 'waiting' ? 0 : view.progress;

  const body = (
    <>
      <Ring progress={progress} size={size}>{ring}</Ring>
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        {chip}
        <span className="font-display text-[15px] font-bold">{title}</span>
        {!compact && <span className="text-[13px] leading-snug text-muted">{detail}</span>}
        {!compact && action}
      </div>
    </>
  );
  return compact
    ? <Link href="/makan" aria-label="Buka Makan dan puasa" className="card flex items-center gap-4 p-4 hover:ring-1 hover:ring-accent">{body}</Link>
    : <section aria-label="Puasa" className="card flex items-center gap-4 p-4">{body}</section>;
}
