// React hook nad prázdninami (zvlášť, aby schoolHolidays.ts šel použít i v serverových skriptech)
import { useSyncExternalStore } from 'react';
import { getHolidaySnapshot, subscribeHolidays } from './schoolHolidays';

/** Prázdniny a svátky platné pro přihlášeného (včetně jarních prázdnin jeho rodiny) */
export function useHolidays() {
  return useSyncExternalStore(subscribeHolidays, getHolidaySnapshot);
}
