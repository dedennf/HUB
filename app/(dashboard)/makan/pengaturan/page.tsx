import type { Metadata } from 'next';
import { PageHeader } from '@/components/ui/Section';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/data';
import { akgTargets } from '@/lib/nutrition/akg';
import { hhmm } from '@/lib/nutrition/fasting';
import { getNutritionProfile } from '@/lib/nutrition/store';
import { todayIso } from '@/lib/time';
import { ProfileForm, type ProfileValues } from './ProfileForm';

export const metadata: Metadata = { title: 'Pengaturan makan' };

export default async function MakanPengaturanPage() {
  await requireUser();
  const p = await getNutritionProfile(await db());
  const today = todayIso();
  const v: ProfileValues = {
    sex: p?.sex ?? '', birth_date: p?.birth_date ?? '', height_cm: p?.height_cm?.toString() ?? '', weight_kg: p?.weight_kg?.toString() ?? '',
    goal: p?.goal ?? 'maintain', target_water_ml: p?.target_water_ml?.toString() ?? '',
    fasting_enabled: p?.fasting_enabled ?? false, fasting_protocol: p?.fasting_protocol ?? '16_8',
    eat_start: hhmm(p?.eat_start ?? '12:00'), eat_end: hhmm(p?.eat_end ?? '20:00'), acked: !!p?.safety_ack_at,
    remind_window_open: p?.remind_window_open ?? true, remind_window_close: p?.remind_window_close ?? true, remind_water: p?.remind_water ?? true,
    water_interval_min: p?.water_interval_min ?? 120, water_start: hhmm(p?.water_start ?? '07:00'), water_end: hhmm(p?.water_end ?? '22:00'),
    daily_food_budget: p?.daily_food_budget?.toString() ?? '', avoid: (p?.avoid ?? []).join(', '), remind_meals: p?.remind_meals ?? true,
  };
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="Pengaturan makan" back={{ href: '/makan', label: 'Makan & puasa' }} />
      <ProfileForm v={v} waterHint={akgTargets(p?.sex, p?.birth_date, today)?.water_ml ?? null} />
    </div>
  );
}
