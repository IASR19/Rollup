import {
  addBusinessDays,
  businessDaysBetween,
  calendarDaysBetween,
  easterSunday,
  mondayOf,
  nationalHolidays,
  todaySaoPaulo,
} from './business-days';

const holidays = new Set(nationalHolidays([2026, 2027]).map((h) => h.date));

describe('business days', () => {
  it('skips weekends', () => {
    expect(addBusinessDays('2026-12-04', 1, new Set())).toBe('2026-12-07'); // Fri → Mon
    expect(addBusinessDays('2026-12-07', 5, new Set())).toBe('2026-12-14');
  });

  it('skips national holidays', () => {
    // 2026-12-25 is a Friday (Natal): Thu 24 + 1 business day = Mon 28.
    expect(addBusinessDays('2026-12-24', 1, holidays)).toBe('2026-12-28');
    // 2026-11-20 (Consciência Negra) is a Friday.
    expect(businessDaysBetween('2026-11-19', '2026-11-23', holidays)).toBe(1);
  });

  it('counts business days in (from, to]', () => {
    expect(businessDaysBetween('2026-12-07', '2026-12-07', holidays)).toBe(0);
    expect(businessDaysBetween('2026-12-07', '2026-12-11', holidays)).toBe(4);
    expect(businessDaysBetween('2026-12-11', '2026-12-14', holidays)).toBe(1);
    expect(businessDaysBetween('2026-12-14', '2026-12-07', holidays)).toBe(0);
  });

  it('addBusinessDays and businessDaysBetween are inverse', () => {
    for (const start of ['2026-12-01', '2026-12-23', '2027-03-24']) {
      for (const n of [1, 3, 5, 10, 20]) {
        expect(businessDaysBetween(start, addBusinessDays(start, n, holidays), holidays)).toBe(n);
      }
    }
  });

  it('computes Good Friday from Easter', () => {
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
    expect(holidays.has('2026-04-03')).toBe(true);
    expect(holidays.has('2027-03-26')).toBe(true);
  });

  it('calendar helpers', () => {
    expect(calendarDaysBetween('2026-12-01', '2026-12-31')).toBe(30);
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(mondayOf('2026-12-13')).toBe('2026-12-07');
    expect(mondayOf('2026-12-09')).toBe('2026-12-07');
    // 02:30 UTC on Dec 8 is still Dec 7 in São Paulo.
    expect(todaySaoPaulo(new Date('2026-12-08T02:30:00Z'))).toBe('2026-12-07');
  });
});
