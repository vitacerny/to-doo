// Vstupní bod pro serverové skripty (GitHub Action "Souhrny dne"): workflow ho zabalí esbuildem
// do scripts/app.bundle.mjs, aby skripty používaly stejnou logiku jako aplikace.
export * from './suplovaniService';
export * from './departureService';
export { PERIODS } from '../data/schoolTimetable';
export { setSpringChoices, noSchoolLabels } from '../data/schoolHolidays';
export * from './giftOccasions';
export { effectiveLessonsForClass } from './serverTimetable';
export { parseLibraryHoursHtml, libraryConflict, DEFAULT_LIBRARY_HOURS } from './libraryHoursService';
