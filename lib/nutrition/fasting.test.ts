import { describe, expect, it } from 'vitest';
import { zonedToIso } from '../time';
import { ageOn, akgTargets, waterTarget } from './akg';
import {
  eatEndFor, fastingView, formatDuration, scheduledFastHours, scheduledStartDue, staleSessionEnd, waterSlotDue, windowCloseSoonDue,
  windowOpenDue, type FastingProfile,
} from './fasting';

const at = (d: string, t: string) => new Date(zonedToIso(d, t));
const P: FastingProfile = {
  fasting_enabled: true, fasting_protocol: '16_8', eat_start: '12:00:00', eat_end: '20:00:00',
  remind_window_open: true, remind_window_close: true, remind_water: true, water_interval_min: 120, water_start: '07:00:00', water_end: '22:00:00',
};

describe('AKG 2019', () => {
  it('laki-laki 22 tahun memakai kelompok 19 sampai 29 tahun', () => {
    expect(ageOn('2004-05-10', '2026-12-07')).toBe(22);
    expect(akgTargets('male', '2004-05-10', '2026-12-07')).toEqual({ energy_kcal: 2650, protein_g: 65, fat_g: 75, carb_g: 430, fiber_g: 37, water_ml: 2500 });
    expect(akgTargets('female', '2004-05-10', '2026-12-07')?.water_ml).toBe(2350);
  });
  it('umur dihitung penuh, kelompok lain belum diisi (tidak mengarang)', () => {
    expect(ageOn('2004-12-08', '2026-12-07')).toBe(21);
    expect(akgTargets('male', '1990-01-01', '2026-12-07')).toBeNull();
    expect(akgTargets(null, '2004-05-10', '2026-12-07')).toBeNull();
  });
  it('target air: angka sendiri menang atas AKG', () => {
    expect(waterTarget({ sex: 'male', birth_date: '2004-05-10' }, '2026-12-07')).toBe(2500);
    expect(waterTarget({ sex: 'male', birth_date: '2004-05-10', target_water_ml: 3000 }, '2026-12-07')).toBe(3000);
    expect(waterTarget(null, '2026-12-07')).toBeNull();
  });
});

describe('jadwal puasa', () => {
  it('jendela dari protokol', () => {
    expect(eatEndFor('16_8', '12:00')).toBe('20:00');
    expect(eatEndFor('18_6', '13:00')).toBe('19:00');
    expect(eatEndFor('14_10', '20:00')).toBe('06:00');
    expect(scheduledFastHours(P)).toBe(16);
  });
  it('kartu: di jendela makan menghitung mundur tutup', () => {
    const v = fastingView(P, null, at('2026-12-07', '15:10'));
    expect(v.mode).toBe('eating');
    if (v.mode === 'eating') { expect(v.remainingMin).toBe(290); expect(formatDuration(v.remainingMin)).toBe('4 j 50 m'); }
  });
  it('kartu: sesi terbuka menang dan menghitung progres terhadap target', () => {
    const v = fastingView(P, { id: 'x', started_at: zonedToIso('2026-12-06', '20:00'), target_hours: 16 }, at('2026-12-07', '09:20'));
    expect(v.mode).toBe('fasting');
    if (v.mode === 'fasting') { expect(formatDuration(v.elapsedMin)).toBe('13 j 20 m'); expect(v.progress).toBeCloseTo(800 / 960); expect(v.opensAt).toBe(zonedToIso('2026-12-07', '12:00')); }
  });
  it('kartu: di luar jendela tanpa sesi menunggu jendela buka, dan mati bila puasa tidak aktif', () => {
    expect(fastingView(P, null, at('2026-12-07', '23:00'))).toEqual({ mode: 'waiting', opensAt: zonedToIso('2026-12-08', '12:00') });
    expect(fastingView({ ...P, fasting_enabled: false }, null, at('2026-12-07', '15:00'))).toEqual({ mode: 'off' });
  });
  it('jendela yang melewati tengah malam', () => {
    const night = { ...P, eat_start: '20:00:00', eat_end: '06:00:00' };
    expect(fastingView(night, null, at('2026-12-07', '02:00')).mode).toBe('eating');
    expect(fastingView(night, null, at('2026-12-07', '10:00')).mode).toBe('waiting');
  });
});

describe('keputusan otomasi', () => {
  it('sesi terjadwal dimulai tepat setelah jendela tutup, dengan toleransi 30 menit', () => {
    expect(scheduledStartDue(P, at('2026-12-07', '20:05'))).toBe(zonedToIso('2026-12-07', '20:00'));
    expect(scheduledStartDue(P, at('2026-12-07', '20:40'))).toBeNull();
    expect(scheduledStartDue({ ...P, fasting_enabled: false }, at('2026-12-07', '20:05'))).toBeNull();
  });
  it('pengingat jendela buka dan satu jam sebelum tutup', () => {
    expect(windowOpenDue(P, at('2026-12-07', '12:00'))).toBe(true);
    expect(windowOpenDue(P, at('2026-12-07', '11:55'))).toBe(false);
    expect(windowOpenDue({ ...P, remind_window_open: false }, at('2026-12-07', '12:00'))).toBe(false);
    expect(windowCloseSoonDue(P, at('2026-12-07', '19:05'))).toBe(true);
    expect(windowCloseSoonDue(P, at('2026-12-07', '19:45'))).toBe(false);
  });
  it('sesi terlupa ditutup di jam buka setelah target tercapai', () => {
    const open = { id: 'x', started_at: zonedToIso('2026-12-05', '20:00'), target_hours: 16 };
    expect(staleSessionEnd(P, open, at('2026-12-07', '09:00'))).toBe(zonedToIso('2026-12-06', '12:00'));
    expect(staleSessionEnd(P, open, at('2026-12-06', '20:00'))).toBeNull();
    // sesi kemarin malam yang lupa diakhiri ditutup saat sesi terjadwal berikutnya dimulai
    const yesterday = { id: 'y', started_at: zonedToIso('2026-12-06', '20:00'), target_hours: 16 };
    expect(staleSessionEnd(P, yesterday, at('2026-12-07', '20:05'), 20)).toBe(zonedToIso('2026-12-07', '12:00'));
    expect(staleSessionEnd(P, yesterday, at('2026-12-07', '09:00'), 20)).toBeNull();
  });
  it('slot minum tiap 2 jam dari 07.00 sampai 22.00', () => {
    expect(waterSlotDue(P, at('2026-12-07', '07:00'))).toBe(0);
    expect(waterSlotDue(P, at('2026-12-07', '09:10'))).toBe(1);
    expect(waterSlotDue(P, at('2026-12-07', '09:40'))).toBeNull();
    expect(waterSlotDue(P, at('2026-12-07', '21:05'))).toBe(7);
    expect(waterSlotDue(P, at('2026-12-07', '22:30'))).toBeNull();
    expect(waterSlotDue(P, at('2026-12-07', '06:50'))).toBeNull();
    expect(waterSlotDue({ ...P, remind_water: false }, at('2026-12-07', '07:00'))).toBeNull();
  });
});
